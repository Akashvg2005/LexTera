import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseLatexLog } from "@lextera/shared";
import { unzipSync } from "fflate";
import { StubAiProviderAdapter } from "./adapters/ai.js";
import { DevAuthVerifier } from "./adapters/auth.js";
import { MemoryQueueAdapter } from "./adapters/queue.js";
import { MemoryStorageAdapter } from "./adapters/storage.js";
import { loadEnv } from "./env.js";
import { MemoryAiRepository } from "./repositories/ai-repository.js";
import { MemoryCompileJobRepository } from "./repositories/compile-repository.js";
import { MemoryProjectRepository } from "./repositories/project-repository.js";
import { MemoryUserRepository } from "./repositories/user-repository.js";
import { buildServer } from "./server.js";
import { AiRateLimiter } from "./services/ai-rate-limiter.js";
import {
  CompileService,
  type LocalCompileExecutor,
} from "./services/compile-service.js";

async function waitForTerminal(
  service: CompileService,
  jobId: string,
): Promise<void> {
  await new Promise<void>((resolve) => {
    const unsub = service.subscribeToJob(jobId, (job) => {
      if (
        ["success", "warning", "failed", "cancelled", "timeout"].includes(
          job.status,
        )
      ) {
        unsub();
        resolve();
      }
    });
    setTimeout(() => {
      unsub();
      resolve();
    }, 1500);
  });
}

describe("Phase 4: Compilation engine, immutable snapshots, cancel & IDOR", () => {
  const alice = { authorization: "Bearer dev:alice" };
  const bob = { authorization: "Bearer dev:bob" };

  it("compiles from immutable snapshot unaffected by concurrent edits and serves PDF", async () => {
    let seenMainContent = "";
    const mockExecutor: LocalCompileExecutor = async (ctx) => {
      const files = unzipSync(new Uint8Array(ctx.snapshotBuffer));
      seenMainContent = Buffer.from(files["main.tex"] ?? []).toString("utf8");
      await new Promise((r) => setTimeout(r, 40));
      return {
        status: "warning",
        pdfBuffer: Buffer.from("%PDF-1.4 fake pdf"),
        logText: "LaTeX Warning: Citation `x' undefined on input line 5.",
        diagnostics: parseLatexLog(
          "LaTeX Warning: Citation `x' undefined on input line 5.",
        ),
        durationMs: 40,
        errorCode: null,
      };
    };

    const storage = new MemoryStorageAdapter();
    const queue = new MemoryQueueAdapter();
    const projects = new MemoryProjectRepository();
    const compileJobs = new MemoryCompileJobRepository();
    const compile = new CompileService(projects, compileJobs, storage, queue, {
      queueMode: "memory",
      localExecutor: mockExecutor,
    });
    const app = await buildServer({
      env: loadEnv({ NODE_ENV: "test", LOG_LEVEL: "silent" }),
      auth: new DevAuthVerifier(),
      storage,
      queue,
      ai: new StubAiProviderAdapter(),
      aiRepo: new MemoryAiRepository(),
      aiRateLimiter: new AiRateLimiter(20),
      database: null,
      users: new MemoryUserRepository(),
      projects,
      compileJobs,
      compile,
    });

    try {
      const { project } = (
        await app.inject({
          method: "POST",
          url: "/v1/projects",
          headers: alice,
          payload: { name: "Snapshot Test" },
        })
      ).json<{ project: { id: string; mainNodeId: string } }>();

      // Enqueue compile (returns 202 + jobId immediately)
      const enqueue = await app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/compile`,
        headers: alice,
      });
      assert.equal(enqueue.statusCode, 202);
      const { jobId } = enqueue.json<{ jobId: string }>();

      // Immediately mutate main.tex while compile is running!
      await app.inject({
        method: "PUT",
        url: `/v1/projects/${project.id}/nodes/${project.mainNodeId}/content`,
        headers: alice,
        payload: { content: "MUTATED DURING COMPILE", expectedVersion: 1 },
      });

      await waitForTerminal(compile, jobId);

      // Snapshot must NOT contain the concurrent edit
      assert.ok(!seenMainContent.includes("MUTATED DURING COMPILE"));
      assert.ok(seenMainContent.includes("\\documentclass"));

      // Job completed with warning + diagnostics + downloadable PDF
      const statusRes = await app.inject({
        method: "GET",
        url: `/v1/projects/${project.id}/compile/${jobId}`,
        headers: alice,
      });
      assert.equal(statusRes.statusCode, 200);
      const body = statusRes.json<{
        job: { status: string; diagnostics: Array<{ line: number }> };
        pdfUrl: string;
      }>();
      assert.equal(body.job.status, "warning");
      assert.equal(body.job.diagnostics[0]?.line, 5);
      assert.ok(body.pdfUrl);

      const pdfRes = await app.inject({
        method: "GET",
        url: `/v1/projects/${project.id}/compile/${jobId}/pdf`,
        headers: alice,
      });
      assert.equal(pdfRes.statusCode, 200);
      assert.equal(pdfRes.headers["content-type"], "application/pdf");
      assert.equal(pdfRes.body, "%PDF-1.4 fake pdf");

      // Bob cannot read, cancel, or download Alice's compile job (IDOR -> 404)
      for (const req of [
        { method: "GET" as const, url: `/v1/projects/${project.id}/compile/${jobId}` },
        { method: "GET" as const, url: `/v1/projects/${project.id}/compile/${jobId}/pdf` },
        { method: "GET" as const, url: `/v1/projects/${project.id}/compile/${jobId}/log` },
        { method: "POST" as const, url: `/v1/projects/${project.id}/compile/${jobId}/cancel` },
      ]) {
        const res = await app.inject({ ...req, headers: bob });
        assert.equal(res.statusCode, 404);
      }
    } finally {
      await app.close();
    }
  });

  it("cancels an in-flight compile job cleanly", async () => {
    const slowExecutor: LocalCompileExecutor = async (ctx) => {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 5000);
        ctx.signal.addEventListener("abort", () => {
          clearTimeout(timer);
          resolve();
        });
      });
      return {
        status: "cancelled",
        pdfBuffer: null,
        logText: "Cancelled by user",
        diagnostics: [],
        durationMs: 10,
        errorCode: "CANCELLED",
      };
    };

    const storage = new MemoryStorageAdapter();
    const queue = new MemoryQueueAdapter();
    const projects = new MemoryProjectRepository();
    const compileJobs = new MemoryCompileJobRepository();
    const compile = new CompileService(projects, compileJobs, storage, queue, {
      queueMode: "memory",
      localExecutor: slowExecutor,
    });
    const app = await buildServer({
      env: loadEnv({ NODE_ENV: "test", LOG_LEVEL: "silent" }),
      auth: new DevAuthVerifier(),
      storage,
      queue,
      ai: new StubAiProviderAdapter(),
      aiRepo: new MemoryAiRepository(),
      aiRateLimiter: new AiRateLimiter(20),
      database: null,
      users: new MemoryUserRepository(),
      projects,
      compileJobs,
      compile,
    });

    try {
      const { project } = (
        await app.inject({
          method: "POST",
          url: "/v1/projects",
          headers: alice,
          payload: { name: "Cancel Test" },
        })
      ).json<{ project: { id: string } }>();

      const { jobId } = (
        await app.inject({
          method: "POST",
          url: `/v1/projects/${project.id}/compile`,
          headers: alice,
        })
      ).json<{ jobId: string }>();

      const cancelRes = await app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/compile/${jobId}/cancel`,
        headers: alice,
      });
      assert.equal(cancelRes.statusCode, 200);
      assert.equal(
        cancelRes.json<{ job: { status: string } }>().job.status,
        "cancelled",
      );
    } finally {
      await app.close();
    }
  });
});
