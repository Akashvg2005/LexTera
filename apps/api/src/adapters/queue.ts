import type { CompileJobMessage, QueueAdapter } from "@lextera/shared";
import { Queue } from "bullmq";
import { Redis } from "ioredis";

export const COMPILE_QUEUE_NAME = "lextera-compile";
export const COMPILE_CANCEL_CHANNEL = "lextera-compile-cancel";

export class BullMQQueueAdapter implements QueueAdapter {
  private readonly connection: Redis;
  private readonly pub: Redis;
  private readonly queue: Queue<CompileJobMessage>;

  constructor(redisUrl: string) {
    this.connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
    this.pub = new Redis(redisUrl);
    this.queue = new Queue<CompileJobMessage>(COMPILE_QUEUE_NAME, {
      connection: this.connection,
    });
  }

  async enqueueCompile(job: CompileJobMessage): Promise<void> {
    await this.queue.add("compile", job, {
      jobId: job.jobId,
      removeOnComplete: 100,
      removeOnFail: 200,
      attempts: 1, // Runaway/failed LaTeX should not blindly retry.
    });
  }

  async publishCancel(jobId: string): Promise<void> {
    await this.pub.publish(COMPILE_CANCEL_CHANNEL, jobId);
  }

  async healthCheck(): Promise<{
    ok: boolean;
    latencyMs: number;
    detail?: string;
  }> {
    const start = performance.now();
    try {
      const pong = await this.pub.ping();
      return {
        ok: pong === "PONG",
        latencyMs: Math.round(performance.now() - start),
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - start),
        detail: err instanceof Error ? err.message : "Redis ping failed",
      };
    }
  }

  async close(): Promise<void> {
    await this.queue.close();
    await this.pub.quit();
    await this.connection.quit();
  }
}

export class MemoryQueueAdapter implements QueueAdapter {
  public readonly enqueued: CompileJobMessage[] = [];
  public readonly cancelled: string[] = [];

  async enqueueCompile(job: CompileJobMessage): Promise<void> {
    this.enqueued.push(job);
  }

  async publishCancel(jobId: string): Promise<void> {
    this.cancelled.push(jobId);
  }

  async healthCheck(): Promise<{
    ok: boolean;
    latencyMs: number;
    detail?: string;
  }> {
    return { ok: true, latencyMs: 0, detail: "memory" };
  }

  async close(): Promise<void> {
    // No resources to release.
  }
}
