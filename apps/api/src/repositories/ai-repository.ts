import { randomUUID } from "node:crypto";
import {
  DEFAULT_LIMITS,
  type AiConversationRecord,
  type AiMessageRecord,
  type AiProposalRecord,
  type AiUsageSummary,
  type ProposalAction,
  type ProposalStats,
  type ProposalStatus,
} from "@lextera/shared";
import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import type { DatabaseClient } from "../db/index.js";
import {
  aiConversations,
  aiMessages,
  aiProposals,
  aiUsageRecords,
} from "../db/schema.js";

export interface RecordUsageInput {
  userId: string;
  projectId: string | null;
  messageId: string | null;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  status: "ok" | "error";
}

export interface AiRepository {
  createConversation(
    projectId: string,
    userId: string,
    title: string,
  ): Promise<AiConversationRecord>;
  listConversations(
    projectId: string,
    userId: string,
  ): Promise<AiConversationRecord[]>;
  getConversation(
    conversationId: string,
    projectId: string,
    userId: string,
  ): Promise<AiConversationRecord | null>;
  addMessage(input: {
    conversationId: string;
    role: "user" | "assistant";
    content: string;
    filesRead: string[];
    compileJobId?: string | null;
  }): Promise<AiMessageRecord>;
  listMessages(
    conversationId: string,
    limit?: number,
  ): Promise<AiMessageRecord[]>;
  recordUsage(input: RecordUsageInput): Promise<void>;
  getUsageSummary(userId: string, monthlyLimitTokens: number, requestsPerMinuteLimit: number): Promise<AiUsageSummary>;
  createProposal(input: {
    messageId: string;
    nodeId: string | null;
    targetPath: string;
    action: ProposalAction;
    expectedVersion: number;
    diffPatch: string;
    proposedContent: string | null;
    rationale: string;
    isDestructive: boolean;
  }): Promise<AiProposalRecord>;
  getProposalForProject(
    projectId: string,
    userId: string,
    proposalId: string,
  ): Promise<AiProposalRecord | null>;
  resolveProposal(
    proposalId: string,
    status: Exclude<ProposalStatus, "pending">,
  ): Promise<AiProposalRecord>;
  getProposalStats(projectId: string, userId: string): Promise<ProposalStats>;
}

function getMonthStartIso(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

export class PostgresAiRepository implements AiRepository {
  constructor(private readonly database: DatabaseClient) {}

  async createConversation(
    projectId: string,
    userId: string,
    title: string,
  ): Promise<AiConversationRecord> {
    const [row] = await this.database.db
      .insert(aiConversations)
      .values({ projectId, userId, title: title.slice(0, 120) })
      .returning();
    if (!row) throw new Error("Failed to create conversation");
    return {
      id: row.id,
      projectId: row.projectId,
      userId: row.userId,
      title: row.title,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listConversations(
    projectId: string,
    userId: string,
  ): Promise<AiConversationRecord[]> {
    const rows = await this.database.db
      .select()
      .from(aiConversations)
      .where(
        and(
          eq(aiConversations.projectId, projectId),
          eq(aiConversations.userId, userId),
        ),
      )
      .orderBy(desc(aiConversations.createdAt));
    return rows.map((r) => ({
      id: r.id,
      projectId: r.projectId,
      userId: r.userId,
      title: r.title,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async getConversation(
    conversationId: string,
    projectId: string,
    userId: string,
  ): Promise<AiConversationRecord | null> {
    const [row] = await this.database.db
      .select()
      .from(aiConversations)
      .where(
        and(
          eq(aiConversations.id, conversationId),
          eq(aiConversations.projectId, projectId),
          eq(aiConversations.userId, userId),
        ),
      )
      .limit(1);
    return row
      ? {
          id: row.id,
          projectId: row.projectId,
          userId: row.userId,
          title: row.title,
          createdAt: row.createdAt.toISOString(),
        }
      : null;
  }

  async addMessage(input: {
    conversationId: string;
    role: "user" | "assistant";
    content: string;
    filesRead: string[];
    compileJobId?: string | null;
  }): Promise<AiMessageRecord> {
    const [row] = await this.database.db
      .insert(aiMessages)
      .values({
        conversationId: input.conversationId,
        role: input.role,
        content: input.content,
        filesRead: input.filesRead,
        compileJobId: input.compileJobId ?? null,
      })
      .returning();
    if (!row) throw new Error("Failed to insert AI message");
    return {
      id: row.id,
      conversationId: row.conversationId,
      role: row.role === "assistant" ? "assistant" : "user",
      content: row.content,
      filesRead: Array.isArray(row.filesRead) ? row.filesRead : [],
      compileJobId: row.compileJobId,
      createdAt: row.createdAt.toISOString(),
    };
  }

  async listMessages(
    conversationId: string,
    limit = 50,
  ): Promise<AiMessageRecord[]> {
    const rows = await this.database.db
      .select()
      .from(aiMessages)
      .where(eq(aiMessages.conversationId, conversationId))
      .orderBy(asc(aiMessages.createdAt))
      .limit(limit);
    return rows.map((row) => ({
      id: row.id,
      conversationId: row.conversationId,
      role: row.role === "assistant" ? "assistant" : "user",
      content: row.content,
      filesRead: Array.isArray(row.filesRead) ? row.filesRead : [],
      compileJobId: row.compileJobId,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async recordUsage(input: RecordUsageInput): Promise<void> {
    await this.database.db.insert(aiUsageRecords).values({
      userId: input.userId,
      projectId: input.projectId,
      messageId: input.messageId,
      provider: input.provider,
      model: input.model,
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      latencyMs: input.latencyMs,
      status: input.status,
    });
  }

  async getUsageSummary(
    userId: string,
    monthlyLimitTokens: number = DEFAULT_LIMITS.aiMonthlySafetyTokenLimit,
    requestsPerMinuteLimit: number = DEFAULT_LIMITS.aiRequestsPerMinute,
  ): Promise<AiUsageSummary> {
    const periodStart = getMonthStartIso();
    const [agg] = await this.database.db
      .select({
        inputTokens: sql<number>`coalesce(sum(${aiUsageRecords.inputTokens}), 0)::int`,
        outputTokens: sql<number>`coalesce(sum(${aiUsageRecords.outputTokens}), 0)::int`,
        requestCount: sql<number>`count(*)::int`,
      })
      .from(aiUsageRecords)
      .where(
        and(
          eq(aiUsageRecords.userId, userId),
          gte(aiUsageRecords.createdAt, new Date(periodStart)),
        ),
      );
    const inputTokens = agg?.inputTokens ?? 0;
    const outputTokens = agg?.outputTokens ?? 0;
    return {
      periodStart,
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      requestCount: agg?.requestCount ?? 0,
      monthlyLimitTokens,
      requestsPerMinuteLimit,
    };
  }

  async createProposal(input: {
    messageId: string;
    nodeId: string | null;
    targetPath: string;
    action: ProposalAction;
    expectedVersion: number;
    diffPatch: string;
    proposedContent: string | null;
    rationale: string;
    isDestructive: boolean;
  }): Promise<AiProposalRecord> {
    const [row] = await this.database.db
      .insert(aiProposals)
      .values({
        messageId: input.messageId,
        nodeId: input.nodeId,
        targetPath: input.targetPath,
        action: input.action,
        expectedVersion: input.expectedVersion,
        diffPatch: input.diffPatch,
        proposedContent: input.proposedContent,
        rationale: input.rationale,
        isDestructive: input.isDestructive,
        status: "pending",
      })
      .returning();
    if (!row) throw new Error("Failed to insert AI proposal");
    return toProposalRecord(row);
  }

  async getProposalForProject(
    projectId: string,
    userId: string,
    proposalId: string,
  ): Promise<AiProposalRecord | null> {
    const [row] = await this.database.db
      .select({ proposal: aiProposals })
      .from(aiProposals)
      .innerJoin(aiMessages, eq(aiProposals.messageId, aiMessages.id))
      .innerJoin(
        aiConversations,
        eq(aiMessages.conversationId, aiConversations.id),
      )
      .where(
        and(
          eq(aiProposals.id, proposalId),
          eq(aiConversations.projectId, projectId),
          eq(aiConversations.userId, userId),
        ),
      )
      .limit(1);
    return row ? toProposalRecord(row.proposal) : null;
  }

  async resolveProposal(
    proposalId: string,
    status: Exclude<ProposalStatus, "pending">,
  ): Promise<AiProposalRecord> {
    const [row] = await this.database.db
      .update(aiProposals)
      .set({ status, resolvedAt: new Date() })
      .where(eq(aiProposals.id, proposalId))
      .returning();
    if (!row) throw new Error(`Proposal not found: ${proposalId}`);
    return toProposalRecord(row);
  }

  async getProposalStats(
    projectId: string,
    userId: string,
  ): Promise<ProposalStats> {
    const rows = await this.database.db
      .select({
        status: aiProposals.status,
        count: sql<number>`count(*)::int`,
      })
      .from(aiProposals)
      .innerJoin(aiMessages, eq(aiProposals.messageId, aiMessages.id))
      .innerJoin(
        aiConversations,
        eq(aiMessages.conversationId, aiConversations.id),
      )
      .where(
        and(
          eq(aiConversations.projectId, projectId),
          eq(aiConversations.userId, userId),
        ),
      )
      .groupBy(aiProposals.status);

    const stats: ProposalStats = {
      pending: 0,
      accepted: 0,
      rejected: 0,
      conflicted: 0,
    };
    for (const r of rows) {
      if (
        r.status === "pending" ||
        r.status === "accepted" ||
        r.status === "rejected" ||
        r.status === "conflicted"
      ) {
        stats[r.status] = r.count;
      }
    }
    return stats;
  }
}

function toProposalRecord(row: typeof aiProposals.$inferSelect): AiProposalRecord {
  return {
    id: row.id,
    messageId: row.messageId,
    nodeId: row.nodeId,
    targetPath: row.targetPath,
    action: row.action as ProposalAction,
    expectedVersion: row.expectedVersion,
    diffPatch: row.diffPatch,
    proposedContent: row.proposedContent,
    rationale: row.rationale,
    isDestructive: row.isDestructive,
    status: row.status as ProposalStatus,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export class MemoryAiRepository implements AiRepository {
  private readonly conversations = new Map<string, AiConversationRecord>();
  private readonly messages = new Map<string, AiMessageRecord[]>();
  public readonly usageRecords: Array<RecordUsageInput & { createdAt: string }> =
    [];
  private readonly proposals = new Map<
    string,
    AiProposalRecord & { projectId: string; userId: string }
  >();
  private readonly messageOwner = new Map<
    string,
    { projectId: string; userId: string }
  >();

  async createConversation(
    projectId: string,
    userId: string,
    title: string,
  ): Promise<AiConversationRecord> {
    const rec: AiConversationRecord = {
      id: randomUUID(),
      projectId,
      userId,
      title: title.slice(0, 120),
      createdAt: new Date().toISOString(),
    };
    this.conversations.set(rec.id, rec);
    this.messages.set(rec.id, []);
    return { ...rec };
  }

  async listConversations(
    projectId: string,
    userId: string,
  ): Promise<AiConversationRecord[]> {
    return [...this.conversations.values()]
      .filter((c) => c.projectId === projectId && c.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getConversation(
    conversationId: string,
    projectId: string,
    userId: string,
  ): Promise<AiConversationRecord | null> {
    const rec = this.conversations.get(conversationId);
    if (!rec || rec.projectId !== projectId || rec.userId !== userId) {
      return null;
    }
    return { ...rec };
  }

  async addMessage(input: {
    conversationId: string;
    role: "user" | "assistant";
    content: string;
    filesRead: string[];
    compileJobId?: string | null;
  }): Promise<AiMessageRecord> {
    const msg: AiMessageRecord = {
      id: randomUUID(),
      conversationId: input.conversationId,
      role: input.role,
      content: input.content,
      filesRead: [...input.filesRead],
      compileJobId: input.compileJobId ?? null,
      createdAt: new Date().toISOString(),
    };
    const arr = this.messages.get(input.conversationId) ?? [];
    arr.push(msg);
    this.messages.set(input.conversationId, arr);
    const conv = this.conversations.get(input.conversationId);
    if (conv) {
      this.messageOwner.set(msg.id, {
        projectId: conv.projectId,
        userId: conv.userId,
      });
    }
    return { ...msg };
  }

  async listMessages(
    conversationId: string,
    limit = 50,
  ): Promise<AiMessageRecord[]> {
    const arr = this.messages.get(conversationId) ?? [];
    return arr.slice(-limit).map((m) => ({ ...m }));
  }

  async recordUsage(input: RecordUsageInput): Promise<void> {
    this.usageRecords.push({ ...input, createdAt: new Date().toISOString() });
  }

  async getUsageSummary(
    userId: string,
    monthlyLimitTokens: number = DEFAULT_LIMITS.aiMonthlySafetyTokenLimit,
    requestsPerMinuteLimit: number = DEFAULT_LIMITS.aiRequestsPerMinute,
  ): Promise<AiUsageSummary> {
    const periodStart = getMonthStartIso();
    const relevant = this.usageRecords.filter(
      (r) => r.userId === userId && r.createdAt >= periodStart,
    );
    const inputTokens = relevant.reduce((sum, r) => sum + r.inputTokens, 0);
    const outputTokens = relevant.reduce((sum, r) => sum + r.outputTokens, 0);
    return {
      periodStart,
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      requestCount: relevant.length,
      monthlyLimitTokens,
      requestsPerMinuteLimit,
    };
  }

  async createProposal(input: {
    messageId: string;
    nodeId: string | null;
    targetPath: string;
    action: ProposalAction;
    expectedVersion: number;
    diffPatch: string;
    proposedContent: string | null;
    rationale: string;
    isDestructive: boolean;
  }): Promise<AiProposalRecord> {
    const owner = this.messageOwner.get(input.messageId);
    if (!owner) {
      throw new Error(`Message not found for proposal: ${input.messageId}`);
    }
    const rec: AiProposalRecord & { projectId: string; userId: string } = {
      id: randomUUID(),
      messageId: input.messageId,
      nodeId: input.nodeId,
      targetPath: input.targetPath,
      action: input.action,
      expectedVersion: input.expectedVersion,
      diffPatch: input.diffPatch,
      proposedContent: input.proposedContent,
      rationale: input.rationale,
      isDestructive: input.isDestructive,
      status: "pending",
      resolvedAt: null,
      createdAt: new Date().toISOString(),
      projectId: owner.projectId,
      userId: owner.userId,
    };
    this.proposals.set(rec.id, rec);
    const { projectId: _p, userId: _u, ...publicRec } = rec;
    return publicRec;
  }

  async getProposalForProject(
    projectId: string,
    userId: string,
    proposalId: string,
  ): Promise<AiProposalRecord | null> {
    const rec = this.proposals.get(proposalId);
    if (!rec || rec.projectId !== projectId || rec.userId !== userId) {
      return null;
    }
    const { projectId: _p, userId: _u, ...publicRec } = rec;
    return publicRec;
  }

  async resolveProposal(
    proposalId: string,
    status: Exclude<ProposalStatus, "pending">,
  ): Promise<AiProposalRecord> {
    const rec = this.proposals.get(proposalId);
    if (!rec) throw new Error(`Proposal not found: ${proposalId}`);
    rec.status = status;
    rec.resolvedAt = new Date().toISOString();
    const { projectId: _p, userId: _u, ...publicRec } = rec;
    return publicRec;
  }

  async getProposalStats(
    projectId: string,
    userId: string,
  ): Promise<ProposalStats> {
    const stats: ProposalStats = {
      pending: 0,
      accepted: 0,
      rejected: 0,
      conflicted: 0,
    };
    for (const rec of this.proposals.values()) {
      if (rec.projectId === projectId && rec.userId === userId) {
        stats[rec.status] += 1;
      }
    }
    return stats;
  }
}
