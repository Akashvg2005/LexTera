import {
  formatUnifiedDiff,
  isProposalDestructive,
  normalizeProjectPath,
  type AiProposalRecord,
} from "@lextera/shared";
import { z } from "zod";
import type { AiRepository } from "../repositories/ai-repository.js";
import type { ProjectRepository } from "../repositories/project-repository.js";

const RawProposalBlockSchema = z.object({
  targetPath: z.string().min(1),
  action: z.enum(["edit", "create", "delete"]),
  proposedContent: z.string().nullable().optional(),
  rationale: z.string().min(1).max(500),
});

const PROPOSAL_FENCE_RE = /```lextera-proposal\s*([\s\S]*?)```/gi;

/**
 * Extracts validated structured editing proposals from assistant output,
 * computing authoritative unified diffs, expectedVersion locks, and
 * destructive flags server-side (PRD §7.6). Never trusts client/model versions.
 */
export async function extractAndPersistProposals(options: {
  assistantText: string;
  messageId: string;
  userId: string;
  projectId: string;
  projects: ProjectRepository;
  aiRepo: AiRepository;
}): Promise<AiProposalRecord[]> {
  const rawMatches: z.infer<typeof RawProposalBlockSchema>[] = [];
  PROPOSAL_FENCE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = PROPOSAL_FENCE_RE.exec(options.assistantText)) !== null) {
    try {
      const json = JSON.parse(m[1] ?? "");
      const parsed = RawProposalBlockSchema.safeParse(json);
      if (parsed.success) {
        rawMatches.push(parsed.data);
      }
    } catch {
      // Ignore malformed proposal JSON; never apply silently.
    }
  }

  if (rawMatches.length === 0) return [];

  const { entries } = await options.projects.getAllNodesForExport(
    options.userId,
    options.projectId,
  );
  const byPath = new Map(entries.map((e) => [e.node.path, e]));

  const persisted: AiProposalRecord[] = [];

  for (const raw of rawMatches.slice(0, 5)) {
    let safePath: string;
    try {
      safePath = normalizeProjectPath(raw.targetPath);
    } catch {
      // Drop any path-traversal proposal server-side.
      continue;
    }

    const existing = byPath.get(safePath);
    if (raw.action === "edit" && (!existing || existing.node.contentType !== "text")) {
      continue;
    }
    if (raw.action === "delete" && !existing) {
      continue;
    }
    if (raw.action === "create" && existing) {
      continue;
    }

    const beforeText = existing?.textContent ?? "";
    const afterText =
      raw.action === "delete" ? "" : (raw.proposedContent ?? "");

    const { patch, removedLines } = formatUnifiedDiff(
      safePath,
      beforeText,
      afterText,
    );
    const isDestructive = isProposalDestructive(
      raw.action,
      beforeText,
      removedLines,
    );

    const record = await options.aiRepo.createProposal({
      messageId: options.messageId,
      nodeId: existing?.node.id ?? null,
      targetPath: safePath,
      action: raw.action,
      expectedVersion: existing?.node.version ?? 0,
      diffPatch: patch,
      proposedContent: raw.action === "delete" ? null : afterText,
      rationale: raw.rationale,
      isDestructive,
    });
    persisted.push(record);
  }

  return persisted;
}
