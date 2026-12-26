import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
  buildSelectiveAiContext,
  ProjectAiTools,
} from "./services/ai-tools.js";
import { CompileService } from "./services/compile-service.js";

function createTestHarness(envOverrides: Record<string, string> = {}) {
  const env = loadEnv({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    AI_REQUESTS_PER_MINUTE: "20",
    AI_MONTHLY_SAFETY_TOKEN_LIMIT: "500000",
    ...envOverrides,
  });
  const storage = new MemoryStorageAdapter();
  const queue = new MemoryQueueAdapter();
  const projects = new MemoryProjectRepository();
  const compileJobs = new MemoryCompileJobRepository();
  const aiRepo = new MemoryAiRepository();
  const users = new MemoryUserRepository();
  const compile = new CompileService(projects, compileJobs, storage, queue, {
    queueMode: "memory",
  });
  const aiRateLimiter = new AiRateLimiter(env.AI_REQUESTS_PER_MINUTE);

  return {
    env,
    storage,
    queue,
    projects,
    compileJobs,
    aiRepo,
    users,
    compile,
    aiRateLimiter,
  };
}

describe("Phase 5: AI Assistant, controlled tools, metering & rate limits", () => {
  const alice = { authorization: "Bearer dev:alice" };
  const bob = { authorization: "Bearer dev:bob" };

  it("streams SSE response with filesRead citations and records usage", async () => {
    const h = createTestHarness();
    const app = await buildServer({
      ...h,
      auth: new DevAuthVerifier(),
      ai: new StubAiProviderAdapter(),
      database: null,
    });

    try {
      const { project } = (
        await app.inject({
          method: "POST",
          url: "/v1/projects",
          headers: alice,
          payload: { name: "AI Paper" },
        })
      ).json<{ project: { id: string } }>();

      const chatRes = await app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/ai/chat`,
        headers: alice,
        payload: {
          prompt: "Generate a LaTeX table summarizing two experiments",
          activeFilePath: "main.tex",
        },
      });
      assert.equal(chatRes.statusCode, 200);
      assert.match(
        chatRes.headers["content-type"] ?? "",
        /text\/event-stream/,
      );
      assert.match(chatRes.body, /event: meta/);
      assert.match(chatRes.body, /main\.tex/);
      assert.match(chatRes.body, /event: delta/);
      assert.match(chatRes.body, /event: done/);
      assert.match(chatRes.body, /begin\{table\}/);

      // Usage recorded with provider, model, token counts
      assert.equal(h.aiRepo.usageRecords.length, 1);
      assert.equal(h.aiRepo.usageRecords[0]?.provider, "stub");
      assert.ok((h.aiRepo.usageRecords[0]?.outputTokens ?? 0) > 0);

      // Bob cannot read or chat in Alice's project (IDOR -> 404)
      const bobRes = await app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/ai/chat`,
        headers: bob,
        payload: { prompt: "Leak files" },
      });
      assert.equal(bobRes.statusCode, 404);
    } finally {
      await app.close();
    }
  });

  it("enforces per-minute rate limit and monthly safety budget ceiling", async () => {
    const h = createTestHarness({
      AI_REQUESTS_PER_MINUTE: "1",
      AI_MONTHLY_SAFETY_TOKEN_LIMIT: "50",
    });
    const app = await buildServer({
      ...h,
      auth: new DevAuthVerifier(),
      ai: new StubAiProviderAdapter(),
      database: null,
    });

    try {
      const { project } = (
        await app.inject({
          method: "POST",
          url: "/v1/projects",
          headers: alice,
          payload: { name: "Quota Test" },
        })
      ).json<{ project: { id: string } }>();

      const first = await app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/ai/chat`,
        headers: alice,
        payload: { prompt: "Hello" },
      });
      assert.equal(first.statusCode, 200);

      // Second request in same minute hits 429 rate_limited
      const second = await app.inject({
        method: "POST",
        url: `/v1/projects/${project.id}/ai/chat`,
        headers: alice,
        payload: { prompt: "Again" },
      });
      assert.equal(second.statusCode, 429);
      assert.equal(second.json<{ error: string }>().error, "rate_limited");

      // Separate limiter check: monthly ceiling triggers 429 quota_exceeded
      const h2 = createTestHarness({
        AI_REQUESTS_PER_MINUTE: "20",
        AI_MONTHLY_SAFETY_TOKEN_LIMIT: "10",
      });
      const app2 = await buildServer({
        ...h2,
        auth: new DevAuthVerifier(),
        ai: new StubAiProviderAdapter(),
        database: null,
      });
      try {
        const p2 = (
          await app2.inject({
            method: "POST",
            url: "/v1/projects",
            headers: alice,
            payload: { name: "Budget Test" },
          })
        ).json<{ project: { id: string } }>().project;
        await app2.inject({
          method: "POST",
          url: `/v1/projects/${p2.id}/ai/chat`,
          headers: alice,
          payload: { prompt: "Use tokens" },
        });
        const overBudget = await app2.inject({
          method: "POST",
          url: `/v1/projects/${p2.id}/ai/chat`,
          headers: alice,
          payload: { prompt: "Over ceiling" },
        });
        assert.equal(overBudget.statusCode, 429);
        assert.equal(
          overBudget.json<{ error: string }>().error,
          "quota_exceeded",
        );
      } finally {
        await app2.close();
      }
    } finally {
      await app.close();
    }
  });

  it("caps selective context size and rejects path traversal in tools", async () => {
    const h = createTestHarness();
    const user = await h.users.findOrCreateByAuth({
      uid: "alice",
      email: "alice@example.com",
      emailVerified: true,
      displayName: "Alice",
    });
    const project = await h.projects.createProject(user.id, {
      name: "Huge Project",
      engine: "tectonic",
      includeStarter: true,
    });
    await h.projects.createNode(user.id, project.id, {
      path: "huge.tex",
      kind: "file",
      content: "A".repeat(100_000),
    });

    const tools = new ProjectAiTools(
      user.id,
      project.id,
      h.projects,
      h.compileJobs,
    );

    await assert.rejects(() => tools.readFileRange("../etc/passwd"), /traversal/i);

    const ctx = await buildSelectiveAiContext({
      tools,
      activeFilePath: "huge.tex",
      includeCompileLog: true,
      maxTotalChars: 8_000,
    });
    assert.ok(ctx.systemPrompt.length <= 8_500);
    assert.ok(ctx.filesRead.includes("huge.tex"));
    assert.ok(ctx.filesRead.includes("main.tex"));
  });
});
