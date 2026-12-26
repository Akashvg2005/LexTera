import { mkdir } from "node:fs/promises";
import type { CompileJobMessage } from "@lextera/shared";
import { Worker } from "bullmq";
import { Redis } from "ioredis";
import pino from "pino";
import { loadWorkerEnv } from "./env.js";

const COMPILE_QUEUE_NAME = "lextera-compile";
const COMPILE_CANCEL_CHANNEL = "lextera-compile-cancel";

async function main() {
  const env = loadWorkerEnv();
  const logger = pino({
    level: env.LOG_LEVEL,
    base: { service: "lextera-worker" },
  });

  await mkdir(env.COMPILE_WORK_ROOT, { recursive: true });

  const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
  const subscriber = new Redis(env.REDIS_URL);
  const activeControllers = new Map<string, AbortController>();

  await subscriber.subscribe(COMPILE_CANCEL_CHANNEL);
  subscriber.on("message", (_channel, jobId) => {
    const controller = activeControllers.get(jobId);
    if (controller) {
      logger.info({ jobId }, "Received cancel signal");
      controller.abort();
    }
  });

  const worker = new Worker<CompileJobMessage>(
    COMPILE_QUEUE_NAME,
    async (job) => {
      const controller = new AbortController();
      activeControllers.set(job.data.jobId, controller);
      logger.info(
        { jobId: job.data.jobId, projectId: job.data.projectId },
        "Dequeued compile job (Phase 4 will wire R2 snapshot + DB updates)",
      );
      try {
        return { status: "queued", note: "Phase 0 worker scaffold ready" };
      } finally {
        activeControllers.delete(job.data.jobId);
      }
    },
    { connection, concurrency: env.WORKER_CONCURRENCY },
  );

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Shutting down worker");
    await worker.close();
    await subscriber.quit();
    await connection.quit();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  logger.info(
    { concurrency: env.WORKER_CONCURRENCY, workRoot: env.COMPILE_WORK_ROOT },
    "LexTera worker started",
  );
}

main().catch((err) => {
  console.error("Fatal worker startup error:", err);
  process.exit(1);
});
