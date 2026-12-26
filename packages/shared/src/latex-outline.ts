export interface OutlineItem {
  id: string;
  kind: "part" | "chapter" | "section" | "subsection" | "subsubsection" | "label";
  title: string;
  line: number;
  depth: number;
}

const SECTION_RE =
  /\\(part|chapter|section|subsection|subsubsection)\*?\{([^{}]+)\}/;
const LABEL_RE = /\\label\{([^{}]+)\}/g;
const BIB_ENTRY_RE = /@\w+\s*\{\s*([^,\s]+)\s*,/g;

const DEPTH_MAP: Record<OutlineItem["kind"], number> = {
  part: 0,
  chapter: 1,
  section: 2,
  subsection: 3,
  subsubsection: 4,
  label: 5,
};

/** Strips unescaped LaTeX comments on a single line. */
function stripLineComment(line: string): string {
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === "%") {
      let backslashes = 0;
      for (let j = i - 1; j >= 0 && line[j] === "\\"; j -= 1) {
        backslashes += 1;
      }
      if (backslashes % 2 === 0) {
        return line.slice(0, i);
      }
    }
  }
  return line;
}

/**
 * Extracts document outline headings and labels with 1-indexed line numbers
 * for the editor outline panel and Phase 5 AI context builder (PRD §7.3, §7.5).
 */
export function parseLatexOutline(source: string): OutlineItem[] {
  const lines = source.split(/\r?\n/);
  const items: OutlineItem[] = [];

  for (let idx = 0; idx < lines.length; idx += 1) {
    const clean = stripLineComment(lines[idx] ?? "");
    if (!clean.trim()) continue;
    const lineNo = idx + 1;

    const secMatch = SECTION_RE.exec(clean);
    if (secMatch?.[1] && secMatch[2]) {
      const kind = secMatch[1] as OutlineItem["kind"];
      items.push({
        id: `${kind}-${lineNo}-${secMatch[2].trim()}`,
        kind,
        title: secMatch[2].trim(),
        line: lineNo,
        depth: DEPTH_MAP[kind],
      });
    }

    LABEL_RE.lastIndex = 0;
    let labelMatch: RegExpExecArray | null;
    while ((labelMatch = LABEL_RE.exec(clean)) !== null) {
      if (labelMatch[1]) {
        items.push({
          id: `label-${lineNo}-${labelMatch[1].trim()}`,
          kind: "label",
          title: labelMatch[1].trim(),
          line: lineNo,
          depth: DEPTH_MAP.label,
        });
      }
    }
  }

  return items;
}

export function extractLatexLabels(source: string): string[] {
  const labels = new Set<string>();
  const lines = source.split(/\r?\n/);
  for (const rawLine of lines) {
    const clean = stripLineComment(rawLine);
    LABEL_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = LABEL_RE.exec(clean)) !== null) {
      if (m[1]?.trim()) labels.add(m[1].trim());
    }
  }
  return [...labels].sort();
}

export function extractBibKeys(bibSource: string): string[] {
  const keys = new Set<string>();
  BIB_ENTRY_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = BIB_ENTRY_RE.exec(bibSource)) !== null) {
    const key = m[1]?.trim();
    if (key) keys.add(key);
  }
  return [...keys].sort();
}
