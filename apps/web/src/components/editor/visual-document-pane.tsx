"use client";

import {
  applySourcePatch,
  deleteLatexBlock,
  insertLatexBlock,
  parseLatexDocument,
  replaceEquationContent,
  type DocumentBlock,
  type EquationBlock,
  type HeadingBlock,
  type ListBlock,
  type TableBlock,
} from "@lextera/shared";
import katex from "katex";
import "katex/dist/katex.min.css";
import {
  List,
  Plus,
  Sigma,
  Sparkles,
  Table as TableIcon,
  Trash2,
  Type,
  Heading,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

interface VisualDocumentPaneProps {
  source: string;
  filePath: string;
  onSourceChange: (nextSource: string) => void;
  onAskAi: (prompt: string) => void;
}

function renderKatexHtml(latex: string, displayMode: boolean): {
  html: string;
  error: boolean;
} {
  try {
    return {
      html: katex.renderToString(latex || "\\;", {
        displayMode,
        throwOnError: false,
        strict: "ignore",
      }),
      error: false,
    };
  } catch {
    return { html: latex, error: true };
  }
}

/**
 * Renders common inline LaTeX (\textbf, \textit, \emph, \underline, $math$,
 * \cite, \ref, \eqref) into rich preview nodes without losing raw LaTeX fidelity.
 */
function renderInlineLatex(raw: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe =
    /(\$(?:\\\$|[^$])+\$|\\(?:textbf|textit|emph|underline|cite[a-z]*|eqref|ref)\{[^{}]*\})/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let k = 0;

  while ((match = tokenRe.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(raw.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("$") && token.endsWith("$")) {
      const inner = token.slice(1, -1);
      const rendered = renderKatexHtml(inner, false);
      nodes.push(
        <span
          key={`m-${k++}`}
          dangerouslySetInnerHTML={{ __html: rendered.html }}
        />,
      );
    } else if (token.startsWith("\\textbf{")) {
      nodes.push(
        <strong key={`b-${k++}`}>{renderInlineLatex(token.slice(8, -1))}</strong>,
      );
    } else if (token.startsWith("\\textit{")) {
      nodes.push(
        <em key={`i-${k++}`}>{renderInlineLatex(token.slice(8, -1))}</em>,
      );
    } else if (token.startsWith("\\emph{")) {
      nodes.push(
        <em key={`e-${k++}`}>{renderInlineLatex(token.slice(6, -1))}</em>,
      );
    } else if (token.startsWith("\\underline{")) {
      nodes.push(
        <span key={`u-${k++}`} className="underline">
          {renderInlineLatex(token.slice(11, -1))}
        </span>,
      );
    } else if (/^\\cite[a-z]*\{/.test(token)) {
      const key = token.slice(token.indexOf("{") + 1, -1);
      nodes.push(
        <span
          key={`c-${k++}`}
          className="rounded bg-indigo-50 px-1 py-0.5 font-sans text-[11px] text-indigo-700"
        >
          [{key}]
        </span>,
      );
    } else if (token.startsWith("\\eqref{")) {
      const key = token.slice(7, -1);
      nodes.push(
        <span
          key={`eqr-${k++}`}
          className="rounded bg-teal-50 px-1 py-0.5 font-sans text-[11px] text-teal-700"
        >
          ({key})
        </span>,
      );
    } else if (token.startsWith("\\ref{")) {
      const key = token.slice(5, -1);
      nodes.push(
        <span
          key={`r-${k++}`}
          className="rounded bg-teal-50 px-1 py-0.5 font-sans text-[11px] text-teal-700"
        >
          §{key}
        </span>,
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < raw.length) {
    nodes.push(raw.slice(lastIndex));
  }
  return nodes;
}

/**
 * Prism-style bidirectional Visual Document Editor.
 * Editing any title, heading, paragraph, list item, table cell, or equation
 * patches ONLY that exact range inside the LaTeX source code in real time.
 */
export function VisualDocumentPane({
  source,
  filePath,
  onSourceChange,
  onAskAi,
}: VisualDocumentPaneProps) {
  const parsed = useMemo(() => parseLatexDocument(source), [source]);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Compute academic numbering for headings & equations.
  const numbering = useMemo(() => {
    let sec = 0;
    let sub = 0;
    let subsub = 0;
    let eq = 0;
    const map = new Map<string, string>();

    for (const block of parsed.blocks) {
      if (block.type === "heading" && !block.starred) {
        if (block.command === "section") {
          sec += 1;
          sub = 0;
          subsub = 0;
          map.set(block.id, `${sec}`);
        } else if (block.command === "subsection") {
          sub += 1;
          subsub = 0;
          map.set(block.id, `${sec}.${sub}`);
        } else if (block.command === "subsubsection") {
          subsub += 1;
          map.set(block.id, `${sec}.${sub}.${subsub}`);
        }
      } else if (
        block.type === "equation" &&
        !block.env.endsWith("*") &&
        block.env !== "display"
      ) {
        eq += 1;
        map.set(block.id, `(${eq})`);
      }
    }
    return map;
  }, [parsed.blocks]);

  function handleInsertBlock(
    kind: "paragraph" | "section" | "equation" | "list" | "table",
  ) {
    const snippets = {
      paragraph: "Write your new paragraph here. You can include inline math like $a^2 + b^2 = c^2$.",
      section: "\\section{New Section}\nDescribe this section here.",
      equation: "\\begin{equation}\n  f(x) = \\int_{-\\infty}^{\\infty} e^{-x^2} \\, dx\n\\end{equation}",
      list: "\\begin{itemize}\n  \\item First item\n  \\item Second item\n\\end{itemize}",
      table:
        "\\begin{table}[htbp]\n  \\centering\n  \\caption{New Table}\n  \\begin{tabular}{lcc}\n    \\hline\n    Item & Value A & Value B \\\\\n    \\hline\n    Row 1 & 1.0 & 2.0 \\\\\n    \\hline\n  \\end{tabular}\n\\end{table}",
    };
    const next = insertLatexBlock(source, parsed.bodyRange.end, snippets[kind]);
    onSourceChange(next);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-slate-200/75 dark:bg-slate-950">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-3 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        <span>
          Live editable paper · synced to{" "}
          <code className="font-mono text-slate-700 dark:text-slate-200">
            {filePath}
          </code>
        </span>
        <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
          Instant KaTeX sync
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <article
          style={{
            fontFamily:
              'Georgia, Cambria, "Times New Roman", Times, serif',
          }}
          className="mx-auto min-h-[600px] max-w-[740px] rounded-md border border-slate-300 bg-white px-8 py-10 text-slate-900 shadow-md sm:px-12"
        >
          {/* Preamble Title / Author / Date */}
          {(parsed.meta.title || parsed.meta.author || parsed.meta.date) && (
            <header className="mb-8 space-y-2 border-b border-slate-200 pb-6 text-center">
              {parsed.meta.title && (
                <input
                  type="text"
                  aria-label="Document title"
                  value={parsed.meta.title.value}
                  onChange={(e) =>
                    onSourceChange(
                      applySourcePatch(
                        source,
                        parsed.meta.title!.innerRange,
                        e.target.value,
                      ),
                    )
                  }
                  className="w-full rounded px-2 py-1 text-center text-2xl font-bold tracking-tight text-slate-900 transition hover:bg-indigo-50/70 focus:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-400/50"
                />
              )}
              {parsed.meta.author && (
                <input
                  type="text"
                  aria-label="Document author"
                  value={parsed.meta.author.value}
                  onChange={(e) =>
                    onSourceChange(
                      applySourcePatch(
                        source,
                        parsed.meta.author!.innerRange,
                        e.target.value,
                      ),
                    )
                  }
                  className="w-full rounded px-2 py-0.5 text-center text-sm text-slate-700 transition hover:bg-indigo-50/70 focus:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-400/50"
                />
              )}
              {parsed.meta.date && (
                <input
                  type="text"
                  aria-label="Document date"
                  value={parsed.meta.date.value}
                  onChange={(e) =>
                    onSourceChange(
                      applySourcePatch(
                        source,
                        parsed.meta.date!.innerRange,
                        e.target.value,
                      ),
                    )
                  }
                  className="w-full rounded px-2 py-0.5 text-center text-xs text-slate-500 transition hover:bg-indigo-50/70 focus:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-400/50"
                />
              )}
            </header>
          )}

          {/* Body Blocks */}
          <div className="space-y-4">
            {parsed.blocks.length === 0 ? (
              <p className="py-10 text-center font-sans text-xs text-slate-400">
                No editable LaTeX blocks yet. Add a section, paragraph, or
                equation below.
              </p>
            ) : (
              parsed.blocks.map((block) => (
                <EditableBlockWrapper
                  key={block.id}
                  block={block}
                  source={source}
                  onDelete={() =>
                    onSourceChange(deleteLatexBlock(source, block.range))
                  }
                  onAskAi={onAskAi}
                >
                  {block.type === "heading" && (
                    <HeadingEditor
                      block={block}
                      number={numbering.get(block.id)}
                      onChange={(val) =>
                        onSourceChange(
                          applySourcePatch(source, block.innerRange, val),
                        )
                      }
                    />
                  )}
                  {block.type === "paragraph" && (
                    <ParagraphEditor
                      raw={block.raw}
                      editing={editingId === block.id}
                      onStartEdit={() => setEditingId(block.id)}
                      onStopEdit={() => setEditingId(null)}
                      onChange={(val) =>
                        onSourceChange(
                          applySourcePatch(source, block.range, val),
                        )
                      }
                    />
                  )}
                  {block.type === "equation" && (
                    <EquationEditor
                      block={block}
                      eqNumber={numbering.get(block.id)}
                      editing={editingId === block.id}
                      onStartEdit={() => setEditingId(block.id)}
                      onStopEdit={() => setEditingId(null)}
                      onChange={(val) =>
                        onSourceChange(replaceEquationContent(source, block, val))
                      }
                    />
                  )}
                  {block.type === "list" && (
                    <ListEditor
                      block={block}
                      source={source}
                      onSourceChange={onSourceChange}
                    />
                  )}
                  {block.type === "table" && (
                    <TableEditor
                      block={block}
                      source={source}
                      onSourceChange={onSourceChange}
                    />
                  )}
                </EditableBlockWrapper>
              ))
            )}
          </div>

          {/* Insert Block Bar */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-1.5 border-t border-dashed border-slate-300 pt-5 font-sans">
            <span className="mr-1 text-[10px] font-medium uppercase tracking-wider text-slate-400">
              Insert:
            </span>
            {(
              [
                ["paragraph", "Paragraph", Type],
                ["section", "Section", Heading],
                ["equation", "Equation", Sigma],
                ["list", "List", List],
                ["table", "Table", TableIcon],
              ] as const
            ).map(([kind, label, Icon]) => (
              <button
                key={kind}
                type="button"
                onClick={() => handleInsertBlock(kind)}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-700"
              >
                <Plus className="h-3 w-3" />
                <Icon className="h-3 w-3" />
                {label}
              </button>
            ))}
          </div>
        </article>
      </div>
    </div>
  );
}

function EditableBlockWrapper({
  block,
  source,
  onDelete,
  onAskAi,
  children,
}: {
  block: DocumentBlock;
  source: string;
  onDelete: () => void;
  onAskAi: (prompt: string) => void;
  children: ReactNode;
}) {
  const snippet = source.slice(block.range.start, block.range.end).slice(0, 600);
  return (
    <div className="group relative rounded-md px-2 py-1 transition hover:bg-slate-50/90">
      <div className="absolute -top-2.5 right-1 z-10 hidden items-center gap-0.5 rounded-md border border-slate-200 bg-white px-1 py-0.5 font-sans shadow-sm group-hover:flex">
        <button
          type="button"
          title="Ask AI to edit or explain this block"
          onClick={() =>
            onAskAi(
              `Help me improve or explain this LaTeX ${block.type} block:\n\`\`\`latex\n${snippet}\n\`\`\``,
            )
          }
          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-indigo-600 hover:bg-indigo-50"
        >
          <Sparkles className="h-2.5 w-2.5" />
          AI
        </button>
        <button
          type="button"
          title="Delete block from LaTeX"
          aria-label="Delete block"
          onClick={onDelete}
          className="rounded p-0.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
        >
          <Trash2 className="h-3 w-3" />
        </button>
      </div>
      {children}
    </div>
  );
}

function HeadingEditor({
  block,
  number,
  onChange,
}: {
  block: HeadingBlock;
  number?: string;
  onChange: (val: string) => void;
}) {
  const sizeClass =
    block.command === "part" || block.command === "chapter"
      ? "text-xl font-bold mt-4"
      : block.command === "section"
        ? "text-lg font-bold mt-3"
        : block.command === "subsection"
          ? "text-base font-semibold mt-2"
          : "text-sm font-semibold mt-1";

  return (
    <div className="flex items-baseline gap-2">
      {number && (
        <span className="shrink-0 text-slate-500 select-none font-semibold text-sm">
          {number}
        </span>
      )}
      <input
        type="text"
        value={block.text}
        onChange={(e) => onChange(e.target.value)}
        aria-label={`${block.command} heading`}
        className={`w-full rounded bg-transparent px-1 py-0.5 text-slate-900 focus:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-400/40 ${sizeClass}`}
      />
      {block.label && (
        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
          #{block.label}
        </span>
      )}
    </div>
  );
}

function ParagraphEditor({
  raw,
  editing,
  onStartEdit,
  onStopEdit,
  onChange,
}: {
  raw: string;
  editing: boolean;
  onStartEdit: () => void;
  onStopEdit: () => void;
  onChange: (val: string) => void;
}) {
  if (!editing) {
    return (
      <p
        role="button"
        tabIndex={0}
        onClick={onStartEdit}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") onStartEdit();
        }}
        title="Click to edit text (auto-syncs to LaTeX)"
        className="cursor-text whitespace-pre-wrap text-[15px] leading-7 text-slate-800"
      >
        {renderInlineLatex(raw)}
      </p>
    );
  }

  return (
    <div className="space-y-1.5 font-sans">
      <textarea
        autoFocus
        rows={Math.max(2, raw.split("\n").length + 1)}
        value={raw}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onStopEdit}
        className="w-full rounded-md border border-indigo-400 bg-indigo-50/30 p-2 font-mono text-xs leading-5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-400/40"
      />
      <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-500">
        <span>Quick insert:</span>
        {[
          ["B", "\\textbf{bold}"],
          ["I", "\\textit{italic}"],
          ["$x$", "$x^2$"],
          ["cite", "\\cite{key}"],
          ["ref", "\\ref{label}"],
        ].map(([label, snippet]) => (
          <button
            key={label}
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              onChange(`${raw} ${snippet}`);
            }}
            className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono hover:bg-slate-100"
          >
            {label}
          </button>
        ))}
        <span className="ml-auto text-slate-400">Click outside to preview</span>
      </div>
    </div>
  );
}

function EquationEditor({
  block,
  eqNumber,
  editing,
  onStartEdit,
  onStopEdit,
  onChange,
}: {
  block: EquationBlock;
  eqNumber?: string;
  editing: boolean;
  onStartEdit: () => void;
  onStopEdit: () => void;
  onChange: (val: string) => void;
}) {
  const rendered = useMemo(
    () => renderKatexHtml(block.latex, true),
    [block.latex],
  );

  return (
    <div className="my-2">
      <div
        role="button"
        tabIndex={0}
        onClick={onStartEdit}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") onStartEdit();
        }}
        title="Click to edit equation LaTeX"
        className="flex cursor-pointer items-center justify-between gap-4 rounded-md border border-transparent px-3 py-2 hover:border-indigo-200 hover:bg-indigo-50/40"
      >
        <div
          className="min-w-0 flex-1 overflow-x-auto text-center"
          dangerouslySetInnerHTML={{ __html: rendered.html }}
        />
        {(eqNumber || block.label) && (
          <span className="shrink-0 text-xs text-slate-500">
            {eqNumber ?? `(${block.label})`}
          </span>
        )}
      </div>

      {editing && (
        <div className="mt-1 font-sans">
          <textarea
            autoFocus
            rows={Math.max(2, block.latex.split("\n").length)}
            value={block.latex}
            onChange={(e) => onChange(e.target.value)}
            onBlur={onStopEdit}
            aria-label="Equation LaTeX source"
            className="w-full rounded-md border border-teal-400 bg-teal-50/30 p-2 font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-400/40"
          />
          <p className="mt-0.5 text-[10px] text-slate-400">
            Live KaTeX math preview · syncs directly to{" "}
            <code>\begin&#123;{block.env}&#125;</code>
            {block.label ? ` (preserves \\label{${block.label}})` : ""}
          </p>
        </div>
      )}
    </div>
  );
}

function ListEditor({
  block,
  source,
  onSourceChange,
}: {
  block: ListBlock;
  source: string;
  onSourceChange: (next: string) => void;
}) {
  const Tag = block.ordered ? "ol" : "ul";
  return (
    <div className="space-y-1">
      <Tag
        className={`space-y-1 pl-6 text-[15px] leading-7 ${
          block.ordered ? "list-decimal" : "list-disc"
        }`}
      >
        {block.items.map((item, idx) => (
          <li key={idx}>
            <input
              type="text"
              value={item.text}
              aria-label={`List item ${idx + 1}`}
              onChange={(e) =>
                onSourceChange(applySourcePatch(source, item.range, e.target.value))
              }
              className="w-full rounded bg-transparent px-1 py-0.5 text-slate-800 focus:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-400/40"
            />
          </li>
        ))}
      </Tag>
      <button
        type="button"
        onClick={() => {
          const insertion = `\n  \\item New item`;
          const updated =
            source.slice(0, block.innerRange.end).replace(/\s*$/, "") +
            insertion +
            "\n" +
            source.slice(block.innerRange.end);
          onSourceChange(updated);
        }}
        className="ml-6 inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-sans text-[10px] text-slate-500 hover:bg-slate-100 hover:text-indigo-600"
      >
        <Plus className="h-2.5 w-2.5" />
        Add item
      </button>
    </div>
  );
}

function TableEditor({
  block,
  source,
  onSourceChange,
}: {
  block: TableBlock;
  source: string;
  onSourceChange: (next: string) => void;
}) {
  return (
    <div className="my-3 space-y-2">
      {block.caption !== null && block.captionInnerRange && (
        <input
          type="text"
          aria-label="Table caption"
          value={block.caption}
          onChange={(e) =>
            onSourceChange(
              applySourcePatch(source, block.captionInnerRange!, e.target.value),
            )
          }
          className="w-full rounded text-center text-xs font-medium text-slate-700 hover:bg-indigo-50/70 focus:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-400/40"
        />
      )}
      <div className="overflow-x-auto">
        <table className="mx-auto border-collapse border-y-2 border-slate-800 text-sm">
          <tbody>
            {block.rows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className={
                  rIdx === 0
                    ? "border-b border-slate-700 font-semibold"
                    : "border-b border-slate-200 last:border-b-0"
                }
              >
                {row.map((cell, cIdx) => (
                  <td key={cIdx} className="px-2 py-1">
                    <input
                      type="text"
                      value={cell.text}
                      aria-label={`Table row ${rIdx + 1} col ${cIdx + 1}`}
                      onChange={(e) =>
                        onSourceChange(
                          applySourcePatch(source, cell.range, e.target.value),
                        )
                      }
                      className="w-full min-w-[70px] rounded bg-transparent px-1 py-0.5 text-center focus:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-400/40"
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
