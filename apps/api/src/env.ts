import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  APP_VERSION: z.string().default("0.1.0"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  API_HOST: z.string().default("0.0.0.0"),
  CORS_ORIGIN: z.string().default("http://localhost:3000"),

  AUTH_MODE: z.enum(["dev", "firebase"]).default("dev"),
  STORAGE_MODE: z.enum(["memory", "s3"]).default("memory"),
  QUEUE_MODE: z.enum(["memory", "redis"]).default("memory"),
  LOCAL_TECTONIC_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  TECTONIC_BIN: z.string().default("tectonic"),
  TECTONIC_ONLY_CACHED: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  COMPILE_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
  AI_MODE: z.enum(["stub", "openai-compatible", "gemini"]).default("stub"),
  AI_PROVIDER: z.string().default("stub"),
  AI_BASE_URL: z.string().optional(),
  AI_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  AI_DEFAULT_MODEL: z.string().default("stub-model"),
  AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(4096),
  AI_REQUESTS_PER_MINUTE: z.coerce.number().int().positive().default(20),
  AI_MONTHLY_SAFETY_TOKEN_LIMIT: z.coerce.number().int().positive().default(500_000),

  DATABASE_URL: z.string().optional(),
  REDIS_URL: z.string().default("redis://localhost:6379"),

  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default("auto"),
  S3_BUCKET: z.string().default("lextera-dev"),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_FORCE_PATH_STYLE: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),

  FIREBASE_PROJECT_ID: z.string().optional(),
  FIREBASE_APP_CHECK_ENFORCED: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});

export type ApiEnv = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): ApiEnv {
  return EnvSchema.parse(source);
}
