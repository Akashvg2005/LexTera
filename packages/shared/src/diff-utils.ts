/**
 * Lightweight deterministic line diff & destructive-edit detector used for
 * Phase 6 structured AI editing proposals (PRD §7.6). Zero external deps.
 */
export interface DiffLine {
  kind: "context" | "add" | "remove";
  text: string;
}

export function computeLineDiff(before: string, after: string): {
  lines: DiffLine[];
  addedLines: number;
  removedLines: number;
} {
  const a = before === "" ? [] : before.split(/\r?\n/);
  const b = after === "" ? [] : after.split(/\r?\n/);

  // Cap DP table size for very large files; fall back to block replacement.
  if (a.length * b.length > 250_000) {
    return {
      lines: [
        ...a.map((text) => ({ kind: "remove" as const, text })),
        ...b.map((text) => ({ kind: "add" as const, text })),
      ],
      addedLines: b.length,
      removedLines: a.length,
    };
  }

  const m = a.length;
  const n = b.length;
  const dp: Int32Array[] = Array.from(
    { length: m + 1 },
    () => new Int32Array(n + 1),
  );

  for (let i = m - 1; i >= 0; i -= 1) {
    const row = dp[i]!;
    const nextRow = dp[i + 1]!;
    for (let j = n - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        row[j] = (nextRow[j + 1] ?? 0) + 1;
      } else {
        row[j] = Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0);
      }
    }
  }

  const lines: DiffLine[] = [];
  let addedLines = 0;
  let removedLines = 0;
  let i = 0;
  let j = 0;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({ kind: "context", text: a[i] ?? "" });
      i += 1;
      j += 1;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      lines.push({ kind: "remove", text: a[i] ?? "" });
      removedLines += 1;
      i += 1;
    } else {
      lines.push({ kind: "add", text: b[j] ?? "" });
      addedLines += 1;
      j += 1;
    }
  }
  while (i < m) {
    lines.push({ kind: "remove", text: a[i] ?? "" });
    removedLines += 1;
    i += 1;
  }
  while (j < n) {
    lines.push({ kind: "add", text: b[j] ?? "" });
    addedLines += 1;
    j += 1;
  }

  return { lines, addedLines, removedLines };
}

export function formatUnifiedDiff(
  filePath: string,
  before: string,
  after: string,
): { patch: string; addedLines: number; removedLines: number } {
  const { lines, addedLines, removedLines } = computeLineDiff(before, after);
  const header = [`--- a/${filePath}`, `+++ b/${filePath}`];
  const body = lines.map((line) => {
    const prefix =
      line.kind === "add" ? "+" : line.kind === "remove" ? "-" : " ";
    return `${prefix}${line.text}`;
  });
  return {
    patch: [...header, ...body].join("\n"),
    addedLines,
    removedLines,
  };
}

/**
 * Flags edits that delete files or remove a substantial portion of existing content
 * so UI/backend require explicit user confirmation (PRD §7.6).
 */
export function isProposalDestructive(
  action: "edit" | "create" | "delete",
  before: string,
  removedLines: number,
): boolean {
  if (action === "delete") return true;
  if (action === "create") return false;
  const totalBefore = before === "" ? 0 : before.split(/\r?\n/).length;
  if (removedLines >= 10) return true;
  if (totalBefore > 0 && removedLines / totalBefore > 0.3) return true;
  return false;
}
