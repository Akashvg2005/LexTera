import { randomUUID } from "node:crypto";
import cors from "@fastify/cors";
import {
  DEFAULT_LIMITS,
  UpdateUserProfileSchema,
  type AiProviderAdapter,
  type AuthVerifier,
  type QueueAdapter,
  type ReadinessResponse,
  type StorageAdapter,
} from "@lextera/shared";
import Fastify, { type FastifyInstance } from "fastify";
import type { DatabaseClient } from "./db/index.js";
import type { ApiEnv } from "./env.js";
import { createRequireAuth } from "./middleware/auth.js";
import type { AiRepository } from "./repositories/ai-repository.js";
import type { CompileJobRepository } from "./repositories/compile-repository.js";
import {
  HttpDomainError,
  type ProjectRepository,
} from "./repositories/project-repository.js";
import type { UserRepository } from "./repositories/user-repository.js";
import { registerAiRoutes } from "./routes/ai.js";
import { registerCompileRoutes } from "./routes/compile.js";
import { registerProjectRoutes } from "./routes/projects.js";
import type { AiRateLimiter } from "./services/ai-rate-limiter.js";
import type { CompileService } from "./services/compile-service.js";

export interface AppDependencies {
  env: ApiEnv;
  auth: AuthVerifier;
  storage: StorageAdapter;
  queue: QueueAdapter;
  ai: AiProviderAdapter;
  aiRepo: AiRepository;
  aiRateLimiter: AiRateLimiter;
  database: DatabaseClient | null;
  users: UserRepository;
  projects: ProjectRepository;
  compileJobs: CompileJobRepository;
  compile: CompileService;
}

export async function buildServer(
  deps: AppDependencies,
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: deps.env.LOG_LEVEL,
      base: { service: "lextera-api" },
    },
    genReqId(req) {
      const incoming = req.headers["x-request-id"];
      if (typeof incoming === "string" && incoming.trim().length > 0) {
        return incoming.trim().slice(0, 128);
      }
      return randomUUID();
    },
    bodyLimit: DEFAULT_LIMITS.maxTextFileBytes + 1024 * 1024,
  });

  await app.register(cors, {
    origin: deps.env.CORS_ORIGIN,
    credentials: true,
  });

  app.addHook("onSend", async (request, reply, payload) => {
    reply.header("x-request-id", request.id);
    return payload;
  });

  app.setErrorHandler((err, request, reply) => {
    if (err instanceof HttpDomainError) {
      return reply.status(err.statusCode).send({
        error: err.code,
        message: err.message,
        requestId: request.id,
      });
    }
    request.log.error({ err, requestId: request.id }, "Unhandled request error");
    const statusCode =
      typeof (err as { statusCode?: unknown }).statusCode === "number"
        ? (err as { statusCode: number }).statusCode
        : 500;
    reply.status(statusCode).send({
      error: statusCode >= 500 ? "internal_error" : "request_error",
      message:
        statusCode >= 500
          ? "An unexpected error occurred."
          : (err as Error).message,
      requestId: request.id,
    });
  });

  app.get("/healthz", async () => {
    return {
      status: "ok" as const,
      service: "lextera-api",
      version: deps.env.APP_VERSION,
      timestamp: new Date().toISOString(),
    };
  });

  app.get("/readyz", async (request, reply) => {
    const [dbCheck, redisCheck, storageCheck] = await Promise.all([
      deps.database
        ? deps.database.healthCheck()
        : Promise.resolve({ ok: true, latencyMs: 0, detail: "disabled" }),
      deps.queue.healthCheck(),
      deps.storage.healthCheck(),
    ]);

    const allOk = dbCheck.ok && redisCheck.ok && storageCheck.ok;
    const response: ReadinessResponse = {
      status: allOk ? "ready" : "not_ready",
      requestId: request.id,
      checks: {
        database: deps.database
          ? {
              status: dbCheck.ok ? "ok" : "error",
              latencyMs: dbCheck.latencyMs,
              detail: dbCheck.detail,
            }
          : { status: "disabled", detail: "DATABASE_URL not configured" },
        redis: {
          status: redisCheck.ok ? "ok" : "error",
          latencyMs: redisCheck.latencyMs,
          detail: redisCheck.detail,
        },
        storage: {
          status: storageCheck.ok ? "ok" : "error",
          latencyMs: storageCheck.latencyMs,
          detail: storageCheck.detail,
        },
      },
    };

    return reply.status(allOk ? 200 : 503).send(response);
  });

  app.get("/v1/limits", async (request) => {
    return {
      requestId: request.id,
      limits: DEFAULT_LIMITS,
      adapters: {
        auth: deps.env.AUTH_MODE,
        storage: deps.env.STORAGE_MODE,
        queue: deps.env.QUEUE_MODE,
        ai: deps.ai.providerName,
      },
    };
  });

  const requireAuth = createRequireAuth({ auth: deps.auth, users: deps.users });

  app.get("/v1/me", { preHandler: [requireAuth] }, async (request) => {
    return {
      requestId: request.id,
      user: request.currentUser,
    };
  });

  app.patch(
    "/v1/me/preferences",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const parsed = UpdateUserProfileSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: "validation_error",
          message: "Invalid profile preferences payload.",
          issues: parsed.error.issues,
          requestId: request.id,
        });
      }

      const currentUser = request.currentUser!;
      const updated = await deps.users.updateProfile(
        currentUser.id,
        Boolean(request.authUser?.emailVerified),
        {
          displayName: parsed.data.displayName,
          theme: parsed.data.preferences?.theme,
          aiDisclosureAcceptedAt: parsed.data.preferences?.acceptAiDisclosure
            ? new Date().toISOString()
            : undefined,
        },
      );

      return {
        requestId: request.id,
        user: updated,
      };
    },
  );

  await registerProjectRoutes(app, {
    projects: deps.projects,
    storage: deps.storage,
    requireAuth,
  });

  await registerCompileRoutes(app, {
    compile: deps.compile,
    requireAuth,
  });

  await registerAiRoutes(app, {
    ai: deps.ai,
    aiRepo: deps.aiRepo,
    projects: deps.projects,
    compileJobs: deps.compileJobs,
    compile: deps.compile,
    rateLimiter: deps.aiRateLimiter,
    defaultModel: deps.env.AI_DEFAULT_MODEL,
    maxOutputTokens: deps.env.AI_MAX_OUTPUT_TOKENS,
    monthlyLimitTokens: deps.env.AI_MONTHLY_SAFETY_TOKEN_LIMIT,
    requestsPerMinuteLimit: deps.env.AI_REQUESTS_PER_MINUTE,
    requireAuth,
  });

  return app;
}
