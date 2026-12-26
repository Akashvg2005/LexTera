import { existsSync } from "node:fs";
import path from "node:path";
import {
  OpenAiCompatibleAdapter,
  StubAiProviderAdapter,
} from "./adapters/ai.js";
import { DevAuthVerifier, FirebaseAuthVerifier } from "./adapters/auth.js";
import { BullMQQueueAdapter, MemoryQueueAdapter } from "./adapters/queue.js";
import { MemoryStorageAdapter, S3StorageAdapter } from "./adapters/storage.js";
import { createDatabaseClient } from "./db/index.js";
import { loadEnv } from "./env.js";
import { createLogger } from "./logger.js";
import {
  MemoryAiRepository,
  PostgresAiRepository,
} from "./repositories/ai-repository.js";
import {
  MemoryCompileJobRepository,
  PostgresCompileJobRepository,
} from "./repositories/compile-repository.js";
import {
  MemoryProjectRepository,
  PostgresProjectRepository,
} from "./repositories/project-repository.js";
import {
  MemoryUserRepository,
  PostgresUserRepository,
} from "./repositories/user-repository.js";
import { buildServer } from "./server.js";
import { AiRateLimiter } from "./services/ai-rate-limiter.js";
import { CompileService } from "./services/compile-service.js";
import { createLocalTectonicExecutor } from "./services/local-tectonic-executor.js";

async function main() {
  // Load local .env file automatically if present (Node 22/24 built-in).
  for (const candidate of [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "apps/api/.env"),
  ]) {
    if (existsSync(candidate) && typeof process.loadEnvFile === "function") {
      process.loadEnvFile(candidate);
    }
  }

  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL);

  if (env.NODE_ENV === "production" && env.AUTH_MODE === "dev") {
    throw new Error("AUTH_MODE=dev is forbidden in production");
  }

  const auth =
    env.AUTH_MODE === "firebase"
      ? new FirebaseAuthVerifier({
          projectId: env.FIREBASE_PROJECT_ID,
          enforceAppCheck: env.FIREBASE_APP_CHECK_ENFORCED,
        })
      : new DevAuthVerifier();

  const storage =
    env.STORAGE_MODE === "s3"
      ? new S3StorageAdapter({
          endpoint: env.S3_ENDPOINT,
          region: env.S3_REGION,
          bucket: env.S3_BUCKET,
          accessKeyId: env.S3_ACCESS_KEY_ID ?? "",
          secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? "",
          forcePathStyle: env.S3_FORCE_PATH_STYLE,
        })
      : new MemoryStorageAdapter();

  const queue =
    env.QUEUE_MODE === "redis"
      ? new BullMQQueueAdapter(env.REDIS_URL)
      : new MemoryQueueAdapter();

  const database = env.DATABASE_URL
    ? createDatabaseClient(env.DATABASE_URL)
    : null;

  const users = database
    ? new PostgresUserRepository(database)
    : new MemoryUserRepository();

  const projects = database
    ? new PostgresProjectRepository(database)
    : new MemoryProjectRepository();

  const compileJobs = database
    ? new PostgresCompileJobRepository(database)
    : new MemoryCompileJobRepository();

  const aiRepo = database
    ? new PostgresAiRepository(database)
    : new MemoryAiRepository();

  const aiRateLimiter = new AiRateLimiter(env.AI_REQUESTS_PER_MINUTE);

  if (env.NODE_ENV === "production" && env.LOCAL_TECTONIC_ENABLED) {
    throw new Error(
      "LOCAL_TECTONIC_ENABLED=true is forbidden in production; use isolated worker with QUEUE_MODE=redis.",
    );
  }

  const localExecutor =
    env.QUEUE_MODE === "memory" && env.LOCAL_TECTONIC_ENABLED
      ? createLocalTectonicExecutor({
          tectonicBin: env.TECTONIC_BIN,
          timeoutMs: env.COMPILE_TIMEOUT_MS,
          onlyCached: env.TECTONIC_ONLY_CACHED,
        })
      : undefined;

  const compile = new CompileService(projects, compileJobs, storage, queue, {
    queueMode: env.QUEUE_MODE,
    timeoutMs: env.COMPILE_TIMEOUT_MS,
    localExecutor,
  });

  const geminiKey = env.GEMINI_API_KEY ?? env.AI_API_KEY;
  const ai =
    env.AI_MODE === "gemini" && geminiKey
      ? new OpenAiCompatibleAdapter({
          providerName: "gemini",
          baseUrl:
            env.AI_BASE_URL ??
            "https://generativelanguage.googleapis.com/v1beta/openai",
          apiKey: geminiKey,
        })
      : env.AI_MODE === "openai-compatible" && env.AI_BASE_URL && env.AI_API_KEY
        ? new OpenAiCompatibleAdapter({
            providerName: env.AI_PROVIDER,
            baseUrl: env.AI_BASE_URL,
            apiKey: env.AI_API_KEY,
          })
        : new StubAiProviderAdapter();

  if (env.AI_MODE === "gemini" && geminiKey && env.AI_DEFAULT_MODEL === "stub-model") {
    env.AI_DEFAULT_MODEL = "gemini-3.6-flash";
  }

  const app = await buildServer({
    env,
    auth,
    storage,
    queue,
    ai,
    aiRepo,
    aiRateLimiter,
    database,
    users,
    projects,
    compileJobs,
    compile,
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Shutting down API");
    await app.close();
    await queue.close();
    if (database) await database.close();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({ port: env.API_PORT, host: env.API_HOST });
}

main().catch((err) => {
  console.error("Fatal API startup error:", err);
  process.exit(1);
});
