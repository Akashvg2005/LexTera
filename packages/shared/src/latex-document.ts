/**
 * Source-mapped LaTeX document AST parser & targeted patcher for bidirectional
 * Visual Document <-> LaTeX Code editing (Prism-style WYSIWYM).
 *
 * Every parsed block carries exact `[start, end]` character offsets in the
 * original LaTeX source string so editing any block patches ONLY that span,
 * preserving preamble, comments, labels, macros, and untouched lines.
 */

export interface SourceRange {
  start: number;
  end: number;
}

export interface PreambleMetaField {
  command: "title" | "author" | "date";
  value: string;
  /** Exact range of the inner text inside `{...}`. */
  innerRange: SourceRange;
  fullRange: SourceRange;
}

export interface HeadingBlock {
  id: string;
  type: "heading";
  command: "part" | "chapter" | "section" | "subsection" | "subsubsection";
  starred: boolean;
  text: string;
  label: string | null;
  innerRange: SourceRange;
  range: SourceRange;
}

export interface ParagraphBlock {
  id: string;
  type: "paragraph";
  raw: string;
  range: SourceRange;
}

export interface EquationBlock {
  id: string;
  type: "equation";
  env: "equation" | "equation*" | "align" | "align*" | "display";
  latex: string;
  label: string | null;
  innerRange: SourceRange;
  range: SourceRange;
}

export interface ListItemNode {
  text: string;
  range: SourceRange;
}

export interface ListBlock {
  id: string;
  type: "list";
  ordered: boolean;
  items: ListItemNode[];
  innerRange: SourceRange;
  range: SourceRange;
}

export interface TableCellNode {
  text: string;
  range: SourceRange;
}

export interface TableBlock {
  id: string;
  type: "table";
  caption: string | null;
  captionInnerRange: SourceRange | null;
  colSpec: string;
  rows: TableCellNode[][];
  tabularInnerRange: SourceRange;
  range: SourceRange;
}

export type DocumentBlock =
  | HeadingBlock
  | ParagraphBlock
  | EquationBlock
  | ListBlock
  | TableBlock;

export interface ParsedLatexDocument {
  hasDocumentEnv: boolean;
  meta: {
    title: PreambleMetaField | null;
    author: PreambleMetaField | null;
    date: PreambleMetaField | null;
  };
  bodyRange: SourceRange;
  blocks: DocumentBlock[];
}

/** Finds the matching closing brace `}` starting from the index of `{`. */
function findMatchingBrace(src: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === "\\") {
      i += 1; // skip escaped char
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parsePreambleMeta(
  preamble: string,
  command: "title" | "author" | "date",
): PreambleMetaField | null {
  const re = new RegExp(`\\\\${command}\\s*\\{`);
  const match = re.exec(preamble);
  if (!match) return null;
  const openIdx = match.index + match[0].length - 1;
  const closeIdx = findMatchingBrace(preamble, openIdx);
  if (closeIdx === -1) return null;
  return {
    command,
    value: preamble.slice(openIdx + 1, closeIdx),
    innerRange: { start: openIdx + 1, end: closeIdx },
    fullRange: { start: match.index, end: closeIdx + 1 },
  };
}

function extractLabelText(chunk: string): string | null {
  const m = /\\label\{([^{}]+)\}/.exec(chunk);
  return m?.[1]?.trim() ?? null;
}

/** Strips `\label{...}` from equation display string while keeping raw source editable. */
function stripLabelCommand(chunk: string): string {
  return chunk.replace(/\\label\{[^{}]+\}/g, "").trim();
}

function parseListItems(
  src: string,
  innerStart: number,
  innerEnd: number,
): ListItemNode[] {
  const slice = src.slice(innerStart, innerEnd);
  const items: ListItemNode[] = [];
  const itemRe = /\\item(?:\s*\[[^\]]*\])?/g;
  const positions: Array<{ afterTag: number; tagStart: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(slice)) !== null) {
    positions.push({
      tagStart: m.index,
      afterTag: m.index + m[0].length,
    });
  }

  for (let i = 0; i < positions.length; i += 1) {
    const cur = positions[i]!;
    const next = positions[i + 1];
    const rawStart = innerStart + cur.afterTag;
    const rawEnd = next ? innerStart + next.tagStart : innerEnd;
    const raw = src.slice(rawStart, rawEnd);
    const leadingWs = raw.match(/^\s*/)?.[0].length ?? 0;
    const trailingWs = raw.match(/\s*$/)?.[0].length ?? 0;
    const start = rawStart + leadingWs;
    const end = Math.max(start, rawEnd - trailingWs);
    items.push({
      text: src.slice(start, end),
      range: { start, end },
    });
  }

  return items;
}

function parseTabularRows(
  src: string,
  tabInnerStart: number,
  tabInnerEnd: number,
): TableCellNode[][] {
  const slice = src.slice(tabInnerStart, tabInnerEnd);
  const rows: TableCellNode[][] = [];

  // Split by `\\` (row terminator) outside nested braces.
  const rowSpans: SourceRange[] = [];
  let cursor = 0;
  let depth = 0;
  for (let i = 0; i < slice.length; i += 1) {
    const ch = slice[i];
    if (ch === "{") depth += 1;
    else if (ch === "}" && depth > 0) depth -= 1;
    else if (depth === 0 && ch === "\\" && slice[i + 1] === "\\") {
      rowSpans.push({ start: cursor, end: i });
      i += 1;
      cursor = i + 1;
      // Optional [2pt] spacing after \\
      const afterOpt = slice.slice(cursor).match(/^\s*\[[^\]]*\]/);
      if (afterOpt) cursor += afterOpt[0].length;
    }
  }
  if (cursor < slice.length) {
    rowSpans.push({ start: cursor, end: slice.length });
  }

  for (const span of rowSpans) {
    let rStart = tabInnerStart + span.start;
    let rEnd = tabInnerStart + span.end;
    let rowText = src.slice(rStart, rEnd);

    // Strip leading/trailing rules (\hline, \toprule, \midrule, \bottomrule) from row bounds.
    const leadMatch = rowText.match(
      /^(?:\s|\\hline|\\toprule|\\midrule|\\bottomrule|\\cline\{[^}]*\})*/,
    );
    if (leadMatch) rStart += leadMatch[0].length;
    rowText = src.slice(rStart, rEnd);
    const trailMatch = rowText.match(
      /(?:\s|\\hline|\\toprule|\\midrule|\\bottomrule|\\cline\{[^}]*\})*$/,
    );
    if (trailMatch) rEnd -= trailMatch[0].length;
    rowText = src.slice(rStart, rEnd);

    if (!rowText.trim()) continue;

    // Split row into cells on unescaped `&` outside braces.
    const cells: TableCellNode[] = [];
    let cStart = 0;
    let cDepth = 0;
    for (let i = 0; i < rowText.length; i += 1) {
      const ch = rowText[i];
      if (ch === "\\" && rowText[i + 1] === "&") {
        i += 1;
        continue;
      }
      if (ch === "{") cDepth += 1;
      else if (ch === "}" && cDepth > 0) cDepth -= 1;
      else if (cDepth === 0 && ch === "&") {
        cells.push(makeTrimmedCell(src, rStart + cStart, rStart + i));
        cStart = i + 1;
      }
    }
    cells.push(makeTrimmedCell(src, rStart + cStart, rEnd));
    rows.push(cells);
  }

  return rows;
}

function makeTrimmedCell(
  src: string,
  absStart: number,
  absEnd: number,
): TableCellNode {
  const raw = src.slice(absStart, absEnd);
  const leading = raw.match(/^\s*/)?.[0].length ?? 0;
  const trailing = raw.match(/\s*$/)?.[0].length ?? 0;
  const start = absStart + leading;
  const end = Math.max(start, absEnd - trailing);
  return { text: src.slice(start, end), range: { start, end } };
}

/**
 * Parses a LaTeX file into editable, source-mapped blocks.
 */
export function parseLatexDocument(source: string): ParsedLatexDocument {
  const beginMatch = /\\begin\{document\}/.exec(source);
  const endIdx = source.lastIndexOf("\\end{document}");

  const hasDocumentEnv = Boolean(beginMatch && endIdx !== -1 && endIdx > beginMatch.index);
  const preamble = hasDocumentEnv ? source.slice(0, beginMatch!.index) : "";
  const bodyStart = hasDocumentEnv
    ? beginMatch!.index + beginMatch![0].length
    : 0;
  const bodyEnd = hasDocumentEnv ? endIdx : source.length;

  const meta = {
    title: hasDocumentEnv ? parsePreambleMeta(preamble, "title") : null,
    author: hasDocumentEnv ? parsePreambleMeta(preamble, "author") : null,
    date: hasDocumentEnv ? parsePreambleMeta(preamble, "date") : null,
  };

  const blocks: DocumentBlock[] = [];
  let cursor = bodyStart;
  let seq = 0;

  while (cursor < bodyEnd) {
    // Skip leading whitespace / blank lines
    while (cursor < bodyEnd && /\s/.test(source[cursor] ?? "")) {
      cursor += 1;
    }
    if (cursor >= bodyEnd) break;

    const rest = source.slice(cursor, bodyEnd);

    // Skip single-line comments or standalone \maketitle
    if (rest.startsWith("%")) {
      const nl = source.indexOf("\n", cursor);
      cursor = nl === -1 || nl >= bodyEnd ? bodyEnd : nl + 1;
      continue;
    }
    const makeTitle = /^\\maketitle\b/.exec(rest);
    if (makeTitle) {
      cursor += makeTitle[0].length;
      continue;
    }

    // Headings: \part, \chapter, \section, \subsection, \subsubsection
    const headMatch = /^\\(part|chapter|section|subsection|subsubsection)(\*?)\s*\{/.exec(rest);
    if (headMatch?.[1]) {
      const openIdx = cursor + headMatch[0].length - 1;
      const closeIdx = findMatchingBrace(source, openIdx);
      if (closeIdx !== -1) {
        let blockEnd = closeIdx + 1;
        // Include an immediately following \label{...} on the same block
        const tail = source.slice(blockEnd, bodyEnd);
        const labelTail = /^\s*\\label\{([^{}]+)\}/.exec(tail);
        let label: string | null = null;
        if (labelTail?.[1]) {
          label = labelTail[1].trim();
          blockEnd += labelTail[0].length;
        }
        blocks.push({
          id: `heading-${seq++}-${cursor}`,
          type: "heading",
          command: headMatch[1] as HeadingBlock["command"],
          starred: headMatch[2] === "*",
          text: source.slice(openIdx + 1, closeIdx),
          label,
          innerRange: { start: openIdx + 1, end: closeIdx },
          range: { start: cursor, end: blockEnd },
        });
        cursor = blockEnd;
        continue;
      }
    }

    // Equation / Align environments
    const eqEnv = /^\\begin\{(equation\*?|align\*?)\}/.exec(rest);
    if (eqEnv?.[1]) {
      const envName = eqEnv[1] as EquationBlock["env"];
      const endTag = `\\end{${envName}}`;
      const innerStart = cursor + eqEnv[0].length;
      const envEndIdx = source.indexOf(endTag, innerStart);
      if (envEndIdx !== -1 && envEndIdx < bodyEnd) {
        const innerRaw = source.slice(innerStart, envEndIdx);
        blocks.push({
          id: `eq-${seq++}-${cursor}`,
          type: "equation",
          env: envName,
          latex: stripLabelCommand(innerRaw),
          label: extractLabelText(innerRaw),
          innerRange: { start: innerStart, end: envEndIdx },
          range: { start: cursor, end: envEndIdx + endTag.length },
        });
        cursor = envEndIdx + endTag.length;
        continue;
      }
    }

    // Display math \[ ... \] or $$ ... $$
    if (rest.startsWith("\\[")) {
      const innerStart = cursor + 2;
      const closeIdx = source.indexOf("\\]", innerStart);
      if (closeIdx !== -1 && closeIdx < bodyEnd) {
        const innerRaw = source.slice(innerStart, closeIdx);
        blocks.push({
          id: `disp-${seq++}-${cursor}`,
          type: "equation",
          env: "display",
          latex: stripLabelCommand(innerRaw),
          label: extractLabelText(innerRaw),
          innerRange: { start: innerStart, end: closeIdx },
          range: { start: cursor, end: closeIdx + 2 },
        });
        cursor = closeIdx + 2;
        continue;
      }
    }
    if (rest.startsWith("$$")) {
      const innerStart = cursor + 2;
      const closeIdx = source.indexOf("$$", innerStart);
      if (closeIdx !== -1 && closeIdx < bodyEnd) {
        const innerRaw = source.slice(innerStart, closeIdx);
        blocks.push({
          id: `disp-${seq++}-${cursor}`,
          type: "equation",
          env: "display",
          latex: stripLabelCommand(innerRaw),
          label: extractLabelText(innerRaw),
          innerRange: { start: innerStart, end: closeIdx },
          range: { start: cursor, end: closeIdx + 2 },
        });
        cursor = closeIdx + 2;
        continue;
      }
    }

    // Lists: itemize / enumerate
    const listEnv = /^\\begin\{(itemize|enumerate)\}/.exec(rest);
    if (listEnv?.[1]) {
      const envName = listEnv[1];
      const endTag = `\\end{${envName}}`;
      const innerStart = cursor + listEnv[0].length;
      const envEndIdx = source.indexOf(endTag, innerStart);
      if (envEndIdx !== -1 && envEndIdx < bodyEnd) {
        blocks.push({
          id: `list-${seq++}-${cursor}`,
          type: "list",
          ordered: envName === "enumerate",
          items: parseListItems(source, innerStart, envEndIdx),
          innerRange: { start: innerStart, end: envEndIdx },
          range: { start: cursor, end: envEndIdx + endTag.length },
        });
        cursor = envEndIdx + endTag.length;
        continue;
      }
    }

    // Table float OR bare tabular
    const tableEnv = /^\\begin\{table\}(?:\[[^\]]*\])?/.exec(rest);
    if (tableEnv) {
      const endTag = "\\end{table}";
      const innerStart = cursor + tableEnv[0].length;
      const envEndIdx = source.indexOf(endTag, innerStart);
      if (envEndIdx !== -1 && envEndIdx < bodyEnd) {
        const inner = source.slice(innerStart, envEndIdx);
        const tabMatch = /\\begin\{tabular\}\{([^{}]*)\}/.exec(inner);
        const tabEndTag = "\\end{tabular}";
        if (tabMatch?.[1] !== undefined) {
          const tabInnerStart = innerStart + tabMatch.index + tabMatch[0].length;
          const tabEndIdx = source.indexOf(tabEndTag, tabInnerStart);
          if (tabEndIdx !== -1 && tabEndIdx <= envEndIdx) {
            let caption: string | null = null;
            let captionInnerRange: SourceRange | null = null;
            const capMatch = /\\caption\s*\{/.exec(inner);
            if (capMatch) {
              const capOpen = innerStart + capMatch.index + capMatch[0].length - 1;
              const capClose = findMatchingBrace(source, capOpen);
              if (capClose !== -1 && capClose <= envEndIdx) {
                caption = source.slice(capOpen + 1, capClose);
                captionInnerRange = { start: capOpen + 1, end: capClose };
              }
            }
            blocks.push({
              id: `table-${seq++}-${cursor}`,
              type: "table",
              caption,
              captionInnerRange,
              colSpec: tabMatch[1],
              rows: parseTabularRows(source, tabInnerStart, tabEndIdx),
              tabularInnerRange: { start: tabInnerStart, end: tabEndIdx },
              range: { start: cursor, end: envEndIdx + endTag.length },
            });
            cursor = envEndIdx + endTag.length;
            continue;
          }
        }
      }
    }

    const bareTab = /^\\begin\{tabular\}\{([^{}]*)\}/.exec(rest);
    if (bareTab?.[1] !== undefined) {
      const tabEndTag = "\\end{tabular}";
      const tabInnerStart = cursor + bareTab[0].length;
      const tabEndIdx = source.indexOf(tabEndTag, tabInnerStart);
      if (tabEndIdx !== -1 && tabEndIdx < bodyEnd) {
        blocks.push({
          id: `table-${seq++}-${cursor}`,
          type: "table",
          caption: null,
          captionInnerRange: null,
          colSpec: bareTab[1],
          rows: parseTabularRows(source, tabInnerStart, tabEndIdx),
          tabularInnerRange: { start: tabInnerStart, end: tabEndIdx },
          range: { start: cursor, end: tabEndIdx + tabEndTag.length },
        });
        cursor = tabEndIdx + tabEndTag.length;
        continue;
      }
    }

    // Paragraph: consume until blank line or next recognized block starter.
    let pEnd = cursor;
    while (pEnd < bodyEnd) {
      const nextSlice = source.slice(pEnd, bodyEnd);
      if (pEnd > cursor) {
        if (/^\r?\n[ \t]*\r?\n/.test(nextSlice)) break;
        if (
          /^\r?\n[ \t]*(?:\\(?:part|chapter|section|subsection|subsubsection)\*?\s*\{|\\begin\{(?:equation\*?|align\*?|itemize|enumerate|table|tabular)\}|\\\[|\$\$)/.test(
            nextSlice,
          )
        ) {
          break;
        }
      }
      pEnd += 1;
    }

    const rawPara = source.slice(cursor, pEnd);
    const trimmed = rawPara.trim();
    if (trimmed) {
      const leadWs = rawPara.match(/^\s*/)?.[0].length ?? 0;
      const trailWs = rawPara.match(/\s*$/)?.[0].length ?? 0;
      blocks.push({
        id: `p-${seq++}-${cursor}`,
        type: "paragraph",
        raw: trimmed,
        range: { start: cursor + leadWs, end: pEnd - trailWs },
      });
    }
    cursor = pEnd;
  }

  return {
    hasDocumentEnv,
    meta,
    bodyRange: { start: bodyStart, end: bodyEnd },
    blocks,
  };
}

/** Splices `replacement` into `source` strictly at `range`, leaving everything else intact. */
export function applySourcePatch(
  source: string,
  range: SourceRange,
  replacement: string,
): string {
  return source.slice(0, range.start) + replacement + source.slice(range.end);
}

/** Replaces an equation body while preserving its `\label{...}` command if present. */
export function replaceEquationContent(
  source: string,
  block: EquationBlock,
  nextLatex: string,
): string {
  const labelPart = block.label ? `\n  \\label{${block.label}}` : "";
  const formatted = `\n  ${nextLatex.trim()}${labelPart}\n`;
  return applySourcePatch(source, block.innerRange, formatted);
}

/** Inserts a LaTeX block snippet cleanly after a given offset (or inside document body). */
export function insertLatexBlock(
  source: string,
  insertAt: number,
  snippet: string,
): string {
  const before = source.slice(0, insertAt);
  const after = source.slice(insertAt);
  const needsLeadNewlines = before.endsWith("\n\n")
    ? ""
    : before.endsWith("\n")
      ? "\n"
      : "\n\n";
  const needsTrailNewlines = after.startsWith("\n\n")
    ? ""
    : after.startsWith("\n")
      ? "\n"
      : "\n\n";
  return `${before}${needsLeadNewlines}${snippet.trim()}${needsTrailNewlines}${after}`;
}

/** Deletes a block cleanly including surrounding blank-line collapse. */
export function deleteLatexBlock(source: string, range: SourceRange): string {
  const before = source.slice(0, range.start).replace(/[ \t]*$/, "");
  const after = source.slice(range.end).replace(/^[ \t]*\r?\n/, "");
  return `${before.replace(/\n{3,}$/, "\n\n")}${after}`;
}
