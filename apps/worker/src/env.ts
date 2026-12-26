import { z } from "zod";

const WorkerEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  WORKER_CONCURRENCY: z.coerce.number().int().positive().default(2),
  TECTONIC_BIN: z.string().default("tectonic"),
  TECTONIC_CACHE_DIR: z.string().default("/opt/lextera/tectonic-cache"),
  COMPILE_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  COMPILE_WORK_ROOT: z.string().default("/tmp/lextera-compile"),
});

export type WorkerEnv = z.infer<typeof WorkerEnvSchema>;

export function loadWorkerEnv(source: NodeJS.ProcessEnv = process.env): WorkerEnv {
  return WorkerEnvSchema.parse(source);
}
