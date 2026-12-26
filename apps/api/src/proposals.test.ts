import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AiProviderAdapter } from "@lextera/shared";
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
import { CompileService } from "./services/compile-service.js";

function makeProposalAi(blocks: unknown[]): AiProviderAdapter {
  const text = blocks
    .map((b) => `\`\`\`lextera-proposal\n${JSON.stringify(b)}\n\`\`\``)
    .join("\n");
  return {
    providerName: "test-proposal-ai",
    async generate(req) {
      return {
        provider: "test-proposal-ai",
        model: req.model,
        text,
        inputTokens: 10,
        outputTokens: 20,
        latencyMs: 1,
      };
    },
  };
}

function parseDoneEvent(sseBody: string) {
  const frames = sseBody.split("\n\n");
  for (const frame of frames) {
    if (frame.includes("event: done")) {
      const dataLine = frame.split("\n").find((l) => l.startsWith("data:"));
      if (dataLine) {
        return JSON.parse(dataLine.slice(5).trim()) as {
          proposals: Array<{
            id: string;
            targetPath: string;
            action: string;
            expectedVersion: number;
            isDestructive: boolean;
            status: string;
            diffPatch: string;
          }>;
        };
      }
    }
  }
  return null;
}

describe("Phase 6: AI Editing Proposals, version check, destructive gate & auto-compile", () => {
  const alice = { authorization: "Bearer dev:alice" };
  const bob = { authorization: "Bearer dev:bob" };

  it("accepts valid edit proposal, drops traversal proposals, and triggers auto-compile", async () => {
    const storage = new MemoryStorageAdapter();
    const queue = new MemoryQueueAdapter();
    const projects = new MemoryProjectRepository();
    const compileJobs = new MemoryCompileJobRepository();
    const compile = new CompileService(projects, compileJobs, storage, queue, {
      queueMode: "memory",
    });
    const aiRepo = new MemoryAiRepository();
    const app = await buildServer({
      env: loadEnv({ NODE_ENV: "test", LOG_LEVEL: "silent" }),
      auth: new DevAuthVerifier(),
      storage,
      queue,
      ai: makeProposalAi([
        {
          targetPath: "../evil.tex",
          action: "create",
          proposedContent: "bad",
          rationale: "attempt traversal",
        },
        {
          targetPath: "notes.tex",
          action: "create",
          proposedContent: "\\section{Notes}\nHello!",
          rationale: "Add notes file",
        },
      ]),
      aiRepo,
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
          payload: { name: "Proposal Demo" },
        })
      ).json<{ project: { id: string } }>();

      const chat = await app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/ai/chat`,
        headers: alice,
        payload: { prompt: "Add a notes file" },
      });
      const done = parseDoneEvent(chat.body);
      assert.ok(done);
      // Traversal proposal must be dropped server-side!
      assert.equal(done.proposals.length, 1);
      const prop = done.proposals[0]!;
      assert.equal(prop.targetPath, "notes.tex");

      // Bob cannot accept Alice's proposal (IDOR -> 404)
      const bobAttempt = await app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/ai/proposals/${prop.id}/accept`,
        headers: bob,
      });
      assert.equal(bobAttempt.statusCode, 404);

      // Alice accepts -> file created + compile job enqueued
      const accept = await app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/ai/proposals/${prop.id}/accept`,
        headers: alice,
      });
      assert.equal(accept.statusCode, 200);
      const acceptedBody = accept.json<{
        proposal: { status: string };
        compileJob: { id: string; status: string } | null;
      }>();
      assert.equal(acceptedBody.proposal.status, "accepted");
      assert.ok(acceptedBody.compileJob?.id);

      const stats = (
        await app.inject({
          method: "GET",
          url: `/v1/projects/${project.id}/ai/proposals/stats`,
          headers: alice,
        })
      ).json<{ stats: { accepted: number; pending: number } }>().stats;
      assert.equal(stats.accepted, 1);
      assert.equal(stats.pending, 0);
    } finally {
      await app.close();
    }
  });

  it("rejects stale proposals with 409 conflict without overwriting user edits", async () => {
    const storage = new MemoryStorageAdapter();
    const queue = new MemoryQueueAdapter();
    const projects = new MemoryProjectRepository();
    const compileJobs = new MemoryCompileJobRepository();
    const compile = new CompileService(projects, compileJobs, storage, queue, {
      queueMode: "memory",
    });
    const app = await buildServer({
      env: loadEnv({ NODE_ENV: "test", LOG_LEVEL: "silent" }),
      auth: new DevAuthVerifier(),
      storage,
      queue,
      ai: makeProposalAi([
        {
          targetPath: "main.tex",
          action: "edit",
          proposedContent: "Line 1\nLine 2\nLine 3",
          rationale: "Minor edit to main.tex",
        },
      ]),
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
          payload: { name: "Stale Proposal Test", includeStarter: false },
        })
      ).json<{ project: { id: string } }>();

      const createdMain = (
        await app.inject({
          method: "POST",
          url: `/v1/projects/${project.id}/nodes`,
          headers: alice,
          payload: {
            path: "main.tex",
            kind: "file",
            content: "Line 1\nLine 2\nLine 3",
          },
        })
      ).json<{ node: { id: string } }>().node;

      const chat = await app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/ai/chat`,
        headers: alice,
        payload: { prompt: "Edit main.tex" },
      });
      const prop = parseDoneEvent(chat.body)!.proposals[0]!;

      // User concurrently edits main.tex (v1 -> v2)
      await app.inject({
        method: "PUT",
        url: `/v1/projects/${project.id}/nodes/${createdMain.id}/content`,
        headers: alice,
        payload: { content: "User concurrent edit", expectedVersion: 1 },
      });

      // Accepting stale proposal must fail with 409 and preserve user edit!
      const accept = await app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/ai/proposals/${prop.id}/accept`,
        headers: alice,
      });
      assert.equal(accept.statusCode, 409);
      assert.equal(
        accept.json<{ error: string }>().error,
        "proposal_conflict",
      );

      const contentRes = await app.inject({
        method: "GET",
        url: `/v1/projects/${project.id}/nodes/${createdMain.id}/content`,
        headers: alice,
      });
      assert.equal(
        contentRes.json<{ content: string }>().content,
        "User concurrent edit",
      );
    } finally {
      await app.close();
    }
  });

  it("gates destructive proposals behind explicit confirmation", async () => {
    const storage = new MemoryStorageAdapter();
    const queue = new MemoryQueueAdapter();
    const projects = new MemoryProjectRepository();
    const compileJobs = new MemoryCompileJobRepository();
    const compile = new CompileService(projects, compileJobs, storage, queue, {
      queueMode: "memory",
    });
    const app = await buildServer({
      env: loadEnv({ NODE_ENV: "test", LOG_LEVEL: "silent" }),
      auth: new DevAuthVerifier(),
      storage,
      queue,
      ai: makeProposalAi([
        {
          targetPath: "main.tex",
          action: "delete",
          rationale: "Remove unused draft",
        },
      ]),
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
          payload: { name: "Destructive Test" },
        })
      ).json<{ project: { id: string } }>();

      const chat = await app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/ai/chat`,
        headers: alice,
        payload: { prompt: "Delete main.tex" },
      });
      const prop = parseDoneEvent(chat.body)!.proposals[0]!;
      assert.equal(prop.isDestructive, true);

      // Without confirmation -> 400 confirmation_required
      const blocked = await app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/ai/proposals/${prop.id}/accept`,
        headers: alice,
        payload: {},
      });
      assert.equal(blocked.statusCode, 400);
      assert.equal(
        blocked.json<{ error: string }>().error,
        "confirmation_required",
      );

      // With explicit confirmation -> succeeds
      const confirmed = await app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/ai/proposals/${prop.id}/accept`,
        headers: alice,
        payload: { confirmDestructive: true },
      });
      assert.equal(confirmed.statusCode, 200);
    } finally {
      await app.close();
    }
  });
});
