/**
 * Prototype baseline limits for Phase 0–6 (PRD §8, §9, §10).
 * These values are configurable via environment variables in API/worker services
 * and should be tuned using prototype benchmark measurements.
 */
export const DEFAULT_LIMITS = {
  /** Max single text file size accepted by editor/autosave (5 MB). */
  maxTextFileBytes: 5 * 1024 * 1024,
  /** Max single binary asset upload size (20 MB). */
  maxBinaryAssetBytes: 20 * 1024 * 1024,
  /** Max uploaded ZIP archive size (50 MB). */
  maxZipUploadBytes: 50 * 1024 * 1024,
  /** Max decompressed total bytes allowed from a ZIP import (150 MB). */
  maxZipUncompressedBytes: 150 * 1024 * 1024,
  /** Max number of entries (files + folders) per project / ZIP import. */
  maxProjectEntries: 1000,
  /** Max compression ratio guard against zip bombs. */
  maxZipCompressionRatio: 100,
  /** Default Tectonic compile timeout in milliseconds (60s). */
  compileTimeoutMs: 60_000,
  /** Target typical article compile duration in milliseconds (PRD §9 proposed). */
  targetArticleCompileMs: 15_000,
  /** Default presigned URL TTL in seconds (PRD §10 short-lived URLs). */
  signedUrlTtlSeconds: 300,
  /** Autosave debounce range in milliseconds (PRD §10: 1–2s). */
  autosaveDebounceMs: 1_500,
  /** Default AI per-minute request limit per user (PRD §8). */
  aiRequestsPerMinute: 20,
  /** Default AI per-request output token cap (PRD §8). */
  aiMaxOutputTokens: 4_096,
  /** Default max tool-call iterations per assistant turn. */
  aiMaxToolIterations: 6,
  /** Default P0 monthly token safety ceiling per user before P1 billing tiers. */
  aiMonthlySafetyTokenLimit: 500_000,
} as const;

export type LimitsConfig = {
  [K in keyof typeof DEFAULT_LIMITS]: number;
};
