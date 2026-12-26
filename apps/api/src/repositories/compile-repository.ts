import { randomUUID } from "node:crypto";
import type {
  CompileDiagnostic,
  CompileJobRecord,
  CompileStatus,
  Engine,
} from "@lextera/shared";
import { and, desc, eq } from "drizzle-orm";
import type { DatabaseClient } from "../db/index.js";
import { compileJobs } from "../db/schema.js";

export interface CreateCompileJobInput {
  id?: string;
  projectId: string;
  requestedBy: string;
  engine: Engine;
  snapshotR2Key: string;
}

export interface UpdateCompileJobInput {
  status?: CompileStatus;
  pdfR2Key?: string | null;
  logR2Key?: string | null;
  diagnostics?: CompileDiagnostic[];
  durationMs?: number | null;
  queueWaitMs?: number | null;
  errorCode?: string | null;
  finishedAt?: string | null;
}

export interface CompileJobRepository {
  createJob(input: CreateCompileJobInput): Promise<CompileJobRecord>;
  getJob(projectId: string, jobId: string): Promise<CompileJobRecord | null>;
  getLatestJob(projectId: string): Promise<CompileJobRecord | null>;
  updateJob(
    jobId: string,
    patch: UpdateCompileJobInput,
  ): Promise<CompileJobRecord>;
}

function toRecord(row: typeof compileJobs.$inferSelect): CompileJobRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    requestedBy: row.requestedBy,
    status: row.status as CompileStatus,
    engine: row.engine === "texlive" ? "texlive" : "tectonic",
    snapshotR2Key: row.snapshotR2Key,
    pdfR2Key: row.pdfR2Key,
    logR2Key: row.logR2Key,
    diagnostics: Array.isArray(row.diagnostics)
      ? (row.diagnostics as CompileDiagnostic[])
      : [],
    durationMs: row.durationMs,
    queueWaitMs: row.queueWaitMs,
    errorCode: row.errorCode,
    createdAt: row.createdAt.toISOString(),
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
  };
}

export class PostgresCompileJobRepository implements CompileJobRepository {
  constructor(private readonly database: DatabaseClient) {}

  async createJob(input: CreateCompileJobInput): Promise<CompileJobRecord> {
    const [row] = await this.database.db
      .insert(compileJobs)
      .values({
        ...(input.id ? { id: input.id } : {}),
        projectId: input.projectId,
        requestedBy: input.requestedBy,
        engine: input.engine,
        status: "queued",
        snapshotR2Key: input.snapshotR2Key,
        diagnostics: [],
      })
      .returning();
    if (!row) throw new Error("Failed to create compile job");
    return toRecord(row);
  }

  async getJob(
    projectId: string,
    jobId: string,
  ): Promise<CompileJobRecord | null> {
    const [row] = await this.database.db
      .select()
      .from(compileJobs)
      .where(
        and(eq(compileJobs.id, jobId), eq(compileJobs.projectId, projectId)),
      )
      .limit(1);
    return row ? toRecord(row) : null;
  }

  async getLatestJob(projectId: string): Promise<CompileJobRecord | null> {
    const [row] = await this.database.db
      .select()
      .from(compileJobs)
      .where(eq(compileJobs.projectId, projectId))
      .orderBy(desc(compileJobs.createdAt))
      .limit(1);
    return row ? toRecord(row) : null;
  }

  async updateJob(
    jobId: string,
    patch: UpdateCompileJobInput,
  ): Promise<CompileJobRecord> {
    const [row] = await this.database.db
      .update(compileJobs)
      .set({
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.pdfR2Key !== undefined ? { pdfR2Key: patch.pdfR2Key } : {}),
        ...(patch.logR2Key !== undefined ? { logR2Key: patch.logR2Key } : {}),
        ...(patch.diagnostics !== undefined
          ? { diagnostics: patch.diagnostics }
          : {}),
        ...(patch.durationMs !== undefined
          ? { durationMs: patch.durationMs }
          : {}),
        ...(patch.queueWaitMs !== undefined
          ? { queueWaitMs: patch.queueWaitMs }
          : {}),
        ...(patch.errorCode !== undefined
          ? { errorCode: patch.errorCode }
          : {}),
        ...(patch.finishedAt !== undefined
          ? { finishedAt: patch.finishedAt ? new Date(patch.finishedAt) : null }
          : {}),
      })
      .where(eq(compileJobs.id, jobId))
      .returning();
    if (!row) throw new Error(`Compile job not found: ${jobId}`);
    return toRecord(row);
  }
}

export class MemoryCompileJobRepository implements CompileJobRepository {
  private readonly jobs = new Map<string, CompileJobRecord>();

  async createJob(input: CreateCompileJobInput): Promise<CompileJobRecord> {
    const now = new Date().toISOString();
    const record: CompileJobRecord = {
      id: input.id ?? randomUUID(),
      projectId: input.projectId,
      requestedBy: input.requestedBy,
      status: "queued",
      engine: input.engine,
      snapshotR2Key: input.snapshotR2Key,
      pdfR2Key: null,
      logR2Key: null,
      diagnostics: [],
      durationMs: null,
      queueWaitMs: null,
      errorCode: null,
      createdAt: now,
      finishedAt: null,
    };
    this.jobs.set(record.id, record);
    return { ...record };
  }

  async getJob(
    projectId: string,
    jobId: string,
  ): Promise<CompileJobRecord | null> {
    const job = this.jobs.get(jobId);
    if (!job || job.projectId !== projectId) return null;
    return { ...job };
  }

  async getLatestJob(projectId: string): Promise<CompileJobRecord | null> {
    const matching = [...this.jobs.values()]
      .filter((j) => j.projectId === projectId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return matching[0] ? { ...matching[0] } : null;
  }

  async updateJob(
    jobId: string,
    patch: UpdateCompileJobInput,
  ): Promise<CompileJobRecord> {
    const existing = this.jobs.get(jobId);
    if (!existing) throw new Error(`Compile job not found: ${jobId}`);
    const next: CompileJobRecord = {
      ...existing,
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      ...(patch.pdfR2Key !== undefined ? { pdfR2Key: patch.pdfR2Key } : {}),
      ...(patch.logR2Key !== undefined ? { logR2Key: patch.logR2Key } : {}),
      ...(patch.diagnostics !== undefined
        ? { diagnostics: patch.diagnostics }
        : {}),
      ...(patch.durationMs !== undefined
        ? { durationMs: patch.durationMs }
        : {}),
      ...(patch.queueWaitMs !== undefined
        ? { queueWaitMs: patch.queueWaitMs }
        : {}),
      ...(patch.errorCode !== undefined ? { errorCode: patch.errorCode } : {}),
      ...(patch.finishedAt !== undefined
        ? { finishedAt: patch.finishedAt }
        : {}),
    };
    this.jobs.set(jobId, next);
    return { ...next };
  }
}
