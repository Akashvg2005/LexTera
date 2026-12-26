import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import {
  DEFAULT_LIMITS,
  isTerminalCompileStatus,
  parseLatexLog,
  type CompileDiagnostic,
  type CompileJobRecord,
  type CompileMode,
  type CompileStatus,
  type QueueAdapter,
  type StorageAdapter,
} from "@lextera/shared";
import type { CompileJobRepository } from "../repositories/compile-repository.js";
import {
  HttpDomainError,
  type ProjectRepository,
} from "../repositories/project-repository.js";
import { buildProjectZip } from "./zip-service.js";

export interface CompileExecutionContext {
  job: CompileJobRecord;
  mode: CompileMode;
  mainFilePath: string;
  snapshotBuffer: Buffer;
  signal: AbortSignal;
  onStatus: (status: CompileStatus) => Promise<void>;
}

export interface CompileExecutionResult {
  status: CompileStatus;
  pdfBuffer: Buffer | null;
  logText: string;
  diagnostics: CompileDiagnostic[];
  durationMs: number;
  errorCode: string | null;
}

export type LocalCompileExecutor = (
  ctx: CompileExecutionContext,
) => Promise<CompileExecutionResult>;

export class CompileService {
  private readonly emitter = new EventEmitter();
  private readonly activeControllers = new Map<string, AbortController>();

  constructor(
    private readonly projects: ProjectRepository,
    private readonly compileJobs: CompileJobRepository,
    private readonly storage: StorageAdapter,
    private readonly queue: QueueAdapter,
    private readonly options: {
      queueMode: "memory" | "redis";
      timeoutMs?: number;
      localExecutor?: LocalCompileExecutor;
    },
  ) {
    this.emitter.setMaxListeners(100);
  }

  /**
   * Captures an immutable source snapshot at request time, stores it in R2/storage,
   * inserts a `queued` job record, dispatches asynchronously, and returns immediately.
   */
  async enqueueCompile(
    userId: string,
    projectId: string,
    mode: CompileMode = "full",
  ): Promise<CompileJobRecord> {
    const { project, entries } = await this.projects.getAllNodesForExport(
      userId,
      projectId,
    );

    const mainEntry = project.mainNodeId
      ? entries.find((e) => e.node.id === project.mainNodeId)
      : entries.find(
          (e) =>
            e.node.kind === "file" &&
            e.node.contentType === "text" &&
            e.node.path.toLowerCase().endsWith(".tex"),
        );

    if (!mainEntry) {
      throw new HttpDomainError(
        400,
        "missing_main_file",
        "No main .tex file designated for this project.",
      );
    }

    const zipEntries: Array<{
      path: string;
      kind: "file" | "folder";
      data: Buffer;
    }> = [];

    for (const item of entries) {
      if (item.node.kind === "folder") continue;
      if (item.node.contentType === "text") {
        zipEntries.push({
          path: item.node.path,
          kind: "file",
          data: Buffer.from(item.textContent ?? "", "utf8"),
        });
      } else if (item.r2Key) {
        const buf = await this.storage.getObject(item.r2Key);
        zipEntries.push({ path: item.node.path, kind: "file", data: buf });
      }
    }

    const snapshotBuffer = buildProjectZip(zipEntries);
    const jobId = randomUUID();
    const snapshotR2Key = `snapshots/${projectId}/${jobId}.zip`;
    await this.storage.putObject(
      snapshotR2Key,
      snapshotBuffer,
      "application/zip",
    );

    const job = await this.compileJobs.createJob({
      id: jobId,
      projectId,
      requestedBy: userId,
      engine: project.engine,
      snapshotR2Key,
    });

    this.emitUpdate(job);

    if (this.options.queueMode === "redis") {
      await this.queue.enqueueCompile({
        jobId: job.id,
        projectId,
        requestedBy: userId,
        engine: project.engine,
        mainFilePath: mainEntry.node.path,
        snapshotR2Key,
        timeoutMs: this.options.timeoutMs ?? DEFAULT_LIMITS.compileTimeoutMs,
        enqueuedAt: job.createdAt,
      });
    } else {
      const executor = this.options.localExecutor ?? defaultUnavailableExecutor;
      void this.runLocally(
        job,
        mode,
        mainEntry.node.path,
        snapshotBuffer,
        executor,
      );
    }

    return job;
  }

  async cancelCompile(
    userId: string,
    projectId: string,
    jobId: string,
  ): Promise<CompileJobRecord> {
    await this.projects.getProject(userId, projectId);
    const job = await this.compileJobs.getJob(projectId, jobId);
    if (!job) {
      throw new HttpDomainError(404, "not_found", "Compile job not found.");
    }
    if (isTerminalCompileStatus(job.status)) {
      return job;
    }

    const controller = this.activeControllers.get(jobId);
    if (controller) {
      controller.abort();
    }
    await this.queue.publishCancel(jobId);

    const updated = await this.compileJobs.updateJob(jobId, {
      status: "cancelled",
      errorCode: "CANCELLED",
      finishedAt: new Date().toISOString(),
    });
    this.emitUpdate(updated);
    return updated;
  }

  async getJobWithUrls(
    userId: string,
    projectId: string,
    jobId: string,
  ): Promise<{ job: CompileJobRecord; pdfUrl: string | null }> {
    await this.projects.getProject(userId, projectId);
    const job = await this.compileJobs.getJob(projectId, jobId);
    if (!job) {
      throw new HttpDomainError(404, "not_found", "Compile job not found.");
    }
    const pdfUrl = job.pdfR2Key
      ? await this.storage.getSignedReadUrl(
          job.pdfR2Key,
          DEFAULT_LIMITS.signedUrlTtlSeconds,
        )
      : null;
    return { job, pdfUrl };
  }

  async getLatestJobWithUrls(
    userId: string,
    projectId: string,
  ): Promise<{ job: CompileJobRecord | null; pdfUrl: string | null }> {
    await this.projects.getProject(userId, projectId);
    const job = await this.compileJobs.getLatestJob(projectId);
    if (!job) return { job: null, pdfUrl: null };
    const pdfUrl = job.pdfR2Key
      ? await this.storage.getSignedReadUrl(
          job.pdfR2Key,
          DEFAULT_LIMITS.signedUrlTtlSeconds,
        )
      : null;
    return { job, pdfUrl };
  }

  async getJobPdfBuffer(
    userId: string,
    projectId: string,
    jobId: string,
  ): Promise<Buffer> {
    await this.projects.getProject(userId, projectId);
    const job = await this.compileJobs.getJob(projectId, jobId);
    if (!job || !job.pdfR2Key) {
      throw new HttpDomainError(404, "not_found", "Compiled PDF not found.");
    }
    return this.storage.getObject(job.pdfR2Key);
  }

  async getJobLogText(
    userId: string,
    projectId: string,
    jobId: string,
  ): Promise<string> {
    await this.projects.getProject(userId, projectId);
    const job = await this.compileJobs.getJob(projectId, jobId);
    if (!job) {
      throw new HttpDomainError(404, "not_found", "Compile job not found.");
    }
    if (!job.logR2Key) return "";
    const buf = await this.storage.getObject(job.logR2Key);
    return buf.toString("utf8");
  }

  subscribeToJob(
    jobId: string,
    listener: (job: CompileJobRecord) => void,
  ): () => void {
    const channel = `job:${jobId}`;
    this.emitter.on(channel, listener);
    return () => {
      this.emitter.off(channel, listener);
    };
  }

  private emitUpdate(job: CompileJobRecord) {
    this.emitter.emit(`job:${job.id}`, job);
  }

  private async runLocally(
    initialJob: CompileJobRecord,
    mode: CompileMode,
    mainFilePath: string,
    snapshotBuffer: Buffer,
    executor: LocalCompileExecutor,
  ): Promise<void> {
    const startMs = Date.now();
    const queueWaitMs = Math.max(
      0,
      startMs - new Date(initialJob.createdAt).getTime(),
    );
    const controller = new AbortController();
    this.activeControllers.set(initialJob.id, controller);

    const setStatus = async (status: CompileStatus) => {
      if (controller.signal.aborted && status !== "cancelled") return;
      const updated = await this.compileJobs.updateJob(initialJob.id, {
        status,
        queueWaitMs,
      });
      this.emitUpdate(updated);
    };

    try {
      await setStatus("preparing");
      if (controller.signal.aborted) return;

      await setStatus("compiling");
      if (controller.signal.aborted) return;

      const result = await executor({
        job: initialJob,
        mode,
        mainFilePath,
        snapshotBuffer,
        signal: controller.signal,
        onStatus: setStatus,
      });

      if (controller.signal.aborted) {
        const cancelled = await this.compileJobs.updateJob(initialJob.id, {
          status: "cancelled",
          errorCode: "CANCELLED",
          finishedAt: new Date().toISOString(),
        });
        this.emitUpdate(cancelled);
        return;
      }

      const logR2Key = `logs/${initialJob.projectId}/${initialJob.id}.log`;
      await this.storage.putObject(
        logR2Key,
        result.logText,
        "text/plain; charset=utf-8",
      );

      let pdfR2Key: string | null = null;
      if (result.pdfBuffer) {
        pdfR2Key = `pdfs/${initialJob.projectId}/${initialJob.id}.pdf`;
        await this.storage.putObject(
          pdfR2Key,
          result.pdfBuffer,
          "application/pdf",
        );
      }

      const finalJob = await this.compileJobs.updateJob(initialJob.id, {
        status: result.status,
        pdfR2Key,
        logR2Key,
        diagnostics: result.diagnostics,
        durationMs: result.durationMs,
        queueWaitMs,
        errorCode: result.errorCode,
        finishedAt: new Date().toISOString(),
      });
      this.emitUpdate(finalJob);
    } catch (err) {
      if (controller.signal.aborted) return;
      const msg =
        err instanceof Error ? err.message : "Unexpected compile error.";
      const logR2Key = `logs/${initialJob.projectId}/${initialJob.id}.log`;
      await this.storage.putObject(logR2Key, msg, "text/plain; charset=utf-8");
      const failed = await this.compileJobs.updateJob(initialJob.id, {
        status: "failed",
        logR2Key,
        diagnostics: parseLatexLog(msg),
        durationMs: Date.now() - startMs,
        errorCode: "WORKER_ERROR",
        finishedAt: new Date().toISOString(),
      });
      this.emitUpdate(failed);
    } finally {
      this.activeControllers.delete(initialJob.id);
    }
  }
}

/**
 * Fallback local executor when Redis/Docker worker is not running.
 * Surfaces a clear, actionable diagnostic instead of faking a green compile.
 */
const defaultUnavailableExecutor: LocalCompileExecutor = async (ctx) => {
  const logText = [
    `error: ${ctx.mainFilePath}:1: Tectonic worker is unavailable in local memory queue mode.`,
    "Start Docker Compose (Redis + PostgreSQL + MinIO) and apps/worker with QUEUE_MODE=redis to execute isolated offline Tectonic compiles.",
  ].join("\n");
  return {
    status: "failed",
    pdfBuffer: null,
    logText,
    diagnostics: parseLatexLog(logText),
    durationMs: 0,
    errorCode: "WORKER_UNAVAILABLE",
  };
};
