import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { StorageAdapter } from "@lextera/shared";

/** S3-compatible adapter for Cloudflare R2 (prod) and MinIO (local dev). */
export class S3StorageAdapter implements StorageAdapter {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(options: {
    endpoint?: string;
    region: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    forcePathStyle: boolean;
  }) {
    this.bucket = options.bucket;
    this.client = new S3Client({
      endpoint: options.endpoint,
      region: options.region,
      forcePathStyle: options.forcePathStyle,
      credentials: {
        accessKeyId: options.accessKeyId,
        secretAccessKey: options.secretAccessKey,
      },
    });
  }

  async putObject(
    key: string,
    body: Buffer | Uint8Array | string,
    contentType: string,
  ): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async getObject(key: string): Promise<Buffer> {
    const res = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    );
    if (!res.Body) {
      throw new Error(`Empty object body for key: ${key}`);
    }
    const bytes = await res.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }

  async getSignedReadUrl(key: string, ttlSeconds: number): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { expiresIn: ttlSeconds },
    );
  }

  async getSignedWriteUrl(
    key: string,
    contentType: string,
    ttlSeconds: number,
  ): Promise<string> {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: contentType,
      }),
      { expiresIn: ttlSeconds },
    );
  }

  async healthCheck(): Promise<{
    ok: boolean;
    latencyMs: number;
    detail?: string;
  }> {
    const start = performance.now();
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
      return { ok: true, latencyMs: Math.round(performance.now() - start) };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - start),
        detail: err instanceof Error ? err.message : "Storage check failed",
      };
    }
  }
}

/** In-memory storage stand-in for unit tests and zero-infra local runs. */
export class MemoryStorageAdapter implements StorageAdapter {
  private readonly store = new Map<
    string,
    { data: Buffer; contentType: string }
  >();

  async putObject(
    key: string,
    body: Buffer | Uint8Array | string,
    contentType: string,
  ): Promise<void> {
    const buf =
      typeof body === "string" ? Buffer.from(body, "utf8") : Buffer.from(body);
    this.store.set(key, { data: buf, contentType });
  }

  async getObject(key: string): Promise<Buffer> {
    const entry = this.store.get(key);
    if (!entry) {
      throw new Error(`Object not found: ${key}`);
    }
    return Buffer.from(entry.data);
  }

  async deleteObject(key: string): Promise<void> {
    this.store.delete(key);
  }

  async getSignedReadUrl(key: string, ttlSeconds: number): Promise<string> {
    return `memory://read/${encodeURIComponent(key)}?ttl=${ttlSeconds}`;
  }

  async getSignedWriteUrl(
    key: string,
    contentType: string,
    ttlSeconds: number,
  ): Promise<string> {
    return `memory://write/${encodeURIComponent(key)}?ct=${encodeURIComponent(contentType)}&ttl=${ttlSeconds}`;
  }

  async healthCheck(): Promise<{
    ok: boolean;
    latencyMs: number;
    detail?: string;
  }> {
    return { ok: true, latencyMs: 0, detail: "memory" };
  }
}
