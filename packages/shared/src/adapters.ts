import type { Engine } from "./schemas.js";

/** Verified identity returned by Firebase Auth (or local emulator adapter). */
export interface AuthenticatedUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
}

export interface AuthVerifier {
  verifyIdToken(token: string): Promise<AuthenticatedUser>;
  verifyAppCheck?(token: string | undefined): Promise<void>;
}

/** Object storage contract backed by Cloudflare R2 (prod) or MinIO/memory (local). */
export interface StorageAdapter {
  putObject(
    key: string,
    body: Buffer | Uint8Array | string,
    contentType: string,
  ): Promise<void>;
  getObject(key: string): Promise<Buffer>;
  deleteObject(key: string): Promise<void>;
  getSignedReadUrl(key: string, ttlSeconds: number): Promise<string>;
  getSignedWriteUrl(
    key: string,
    contentType: string,
    ttlSeconds: number,
  ): Promise<string>;
  healthCheck(): Promise<{ ok: boolean; latencyMs: number; detail?: string }>;
}

export interface CompileJobMessage {
  jobId: string;
  projectId: string;
  requestedBy: string;
  engine: Engine;
  mainFilePath: string;
  snapshotR2Key: string;
  timeoutMs: number;
  enqueuedAt: string;
}

/** Queue contract backed by Redis/BullMQ (prod) or in-memory queue (local tests). */
export interface QueueAdapter {
  enqueueCompile(job: CompileJobMessage): Promise<void>;
  publishCancel(jobId: string): Promise<void>;
  healthCheck(): Promise<{ ok: boolean; latencyMs: number; detail?: string }>;
  close(): Promise<void>;
}

export interface AiGenerateRequest {
  model: string;
  systemPrompt: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  maxOutputTokens: number;
}

export interface AiGenerateResponse {
  provider: string;
  model: string;
  text: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

/** Provider-independent AI interface (PRD §8). */
export interface AiProviderAdapter {
  readonly providerName: string;
  generate(request: AiGenerateRequest): Promise<AiGenerateResponse>;
  stream?(
    request: AiGenerateRequest,
    signal?: AbortSignal,
  ): AsyncIterable<
    | { type: "delta"; text: string }
    | { type: "done"; response: AiGenerateResponse }
  >;
}
