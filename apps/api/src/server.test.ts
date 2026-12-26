import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { AuthVerifier } from "@lextera/shared";
import type { FastifyInstance } from "fastify";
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
import { CompileService } from "./services/compile-service.js";

describe("API Phase 0 & Phase 1 endpoints", () => {
  let app: FastifyInstance;

  before(async () => {
    const env = loadEnv({
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      AUTH_MODE: "dev",
      STORAGE_MODE: "memory",
      QUEUE_MODE: "memory",
      AI_MODE: "stub",
    });

    const storage = new MemoryStorageAdapter();
    const queue = new MemoryQueueAdapter();
    const projects = new MemoryProjectRepository();
    const compileJobs = new MemoryCompileJobRepository();
    const compile = new CompileService(projects, compileJobs, storage, queue, {
      queueMode: "memory",
    });

    app = await buildServer({
      env,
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
  });

  after(async () => {
    await app.close();
  });

  it("GET /healthz returns ok and echoes x-request-id", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/healthz",
      headers: { "x-request-id": "test-req-123" },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["x-request-id"], "test-req-123");
    const body = res.json<{ status: string; service: string }>();
    assert.equal(body.status, "ok");
    assert.equal(body.service, "lextera-api");
  });

  it("GET /readyz reports memory adapters ready", async () => {
    const res = await app.inject({ method: "GET", url: "/readyz" });
    assert.equal(res.statusCode, 200);
    const body = res.json<{
      status: string;
      checks: { redis: { status: string }; storage: { status: string } };
    }>();
    assert.equal(body.status, "ready");
    assert.equal(body.checks.redis.status, "ok");
    assert.equal(body.checks.storage.status, "ok");
  });

  it("GET /v1/limits returns prototype defaults", async () => {
    const res = await app.inject({ method: "GET", url: "/v1/limits" });
    assert.equal(res.statusCode, 200);
    const body = res.json<{ limits: { compileTimeoutMs: number } }>();
    assert.equal(body.limits.compileTimeoutMs, 60_000);
  });

  it("rejects unauthenticated requests to protected routes with 401", async () => {
    for (const url of ["/v1/me", "/v1/projects"]) {
      const res = await app.inject({ method: "GET", url });
      assert.equal(res.statusCode, 401, `Expected 401 for ${url}`);
    }
    const patchRes = await app.inject({
      method: "PATCH",
      url: "/v1/me/preferences",
      payload: { preferences: { theme: "dark" } },
    });
    assert.equal(patchRes.statusCode, 401);
  });

  it("rejects invalid bearer tokens with 401", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/me",
      headers: { authorization: "Bearer not-a-valid-token" },
    });
    assert.equal(res.statusCode, 401);
    const body = res.json<{ error: string }>();
    assert.equal(body.error, "invalid_token");
  });

  it("bootstraps user profile idempotently on first sign-in", async () => {
    const headers = { authorization: "Bearer dev:alice" };
    const first = await app.inject({ method: "GET", url: "/v1/me", headers });
    const second = await app.inject({ method: "GET", url: "/v1/me", headers });

    assert.equal(first.statusCode, 200);
    assert.equal(second.statusCode, 200);

    const firstUser = first.json<{
      user: { id: string; firebaseUid: string; preferences: { theme: string } };
    }>().user;
    const secondUser = second.json<{ user: { id: string } }>().user;

    assert.equal(firstUser.id, secondUser.id);
    assert.equal(firstUser.firebaseUid, "alice");
    assert.equal(firstUser.preferences.theme, "light");
  });

  it("persists theme and displayName updates and rejects invalid payloads", async () => {
    const headers = { authorization: "Bearer dev:bob" };
    const bad = await app.inject({
      method: "PATCH",
      url: "/v1/me/preferences",
      headers,
      payload: { preferences: { theme: "neon" } },
    });
    assert.equal(bad.statusCode, 400);

    const updated = await app.inject({
      method: "PATCH",
      url: "/v1/me/preferences",
      headers,
      payload: {
        displayName: "Dr. Bob",
        preferences: { theme: "dark", acceptAiDisclosure: true },
      },
    });
    assert.equal(updated.statusCode, 200);
    const user = updated.json<{
      user: {
        displayName: string;
        preferences: { theme: string; aiDisclosureAcceptedAt?: string };
      };
    }>().user;
    assert.equal(user.displayName, "Dr. Bob");
    assert.equal(user.preferences.theme, "dark");
    assert.ok(user.preferences.aiDisclosureAcceptedAt);
  });

  it("returns empty project list for newly signed-in user", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/v1/projects",
      headers: { authorization: "Bearer dev:carol" },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json<{ projects: unknown[] }>();
    assert.deepEqual(body.projects, []);
  });
});

describe("App Check enforcement", () => {
  it("returns 401 when App Check fails", async () => {
    const strictAuth: AuthVerifier = {
      async verifyIdToken() {
        return {
          uid: "strict-user",
          email: "strict@example.com",
          emailVerified: true,
          displayName: "Strict",
        };
      },
      async verifyAppCheck(token) {
        if (token !== "valid-check") {
          throw new Error("Bad app check");
        }
      },
    };

    const env = loadEnv({
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
      AUTH_MODE: "dev",
      STORAGE_MODE: "memory",
      QUEUE_MODE: "memory",
      AI_MODE: "stub",
    });

    const strictStorage = new MemoryStorageAdapter();
    const strictQueue = new MemoryQueueAdapter();
    const strictProjects = new MemoryProjectRepository();
    const strictCompileJobs = new MemoryCompileJobRepository();
    const strictCompile = new CompileService(
      strictProjects,
      strictCompileJobs,
      strictStorage,
      strictQueue,
      { queueMode: "memory" },
    );

    const strictApp = await buildServer({
      env,
      auth: strictAuth,
      storage: strictStorage,
      queue: strictQueue,
      ai: new StubAiProviderAdapter(),
      aiRepo: new MemoryAiRepository(),
      aiRateLimiter: new AiRateLimiter(20),
      database: null,
      users: new MemoryUserRepository(),
      projects: strictProjects,
      compileJobs: strictCompileJobs,
      compile: strictCompile,
    });

    try {
      const fail = await strictApp.inject({
        method: "GET",
        url: "/v1/me",
        headers: { authorization: "Bearer anything" },
      });
      assert.equal(fail.statusCode, 401);
      assert.equal(fail.json<{ error: string }>().error, "invalid_app_check");

      const ok = await strictApp.inject({
        method: "GET",
        url: "/v1/me",
        headers: {
          authorization: "Bearer anything",
          "x-firebase-appcheck": "valid-check",
        },
      });
      assert.equal(ok.statusCode, 200);
    } finally {
      await strictApp.close();
    }
  });
});
