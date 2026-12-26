import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatUnifiedDiff,
  isProposalDestructive,
} from "./diff-utils.js";
import {
  applySourcePatch,
  parseLatexDocument,
  replaceEquationContent,
  type EquationBlock,
  type HeadingBlock,
  type ListBlock,
  type TableBlock,
} from "./latex-document.js";
import { parseLatexLog } from "./latex-log.js";
import {
  extractBibKeys,
  extractLatexLabels,
  parseLatexOutline,
} from "./latex-outline.js";
import { normalizeProjectPath, isPathSafe } from "./path-utils.js";

describe("normalizeProjectPath", () => {
  it("normalizes clean relative paths and backslashes", () => {
    assert.equal(normalizeProjectPath("chapters\\intro.tex"), "chapters/intro.tex");
    assert.equal(normalizeProjectPath("./sections/01.tex"), "sections/01.tex");
  });

  it("rejects traversal, absolute paths, drive letters, and null bytes", () => {
    assert.equal(isPathSafe("../secret.tex"), false);
    assert.equal(isPathSafe("a/../../b.tex"), false);
    assert.equal(isPathSafe("/etc/passwd"), false);
    assert.equal(isPathSafe("C:\\Windows\\System32\\cmd.exe"), false);
    assert.equal(isPathSafe("bad\0.tex"), false);
  });
});

describe("parseLatexLog", () => {
  it("parses tectonic errors with file and line", () => {
    const sample = "error: main.tex:42: Undefined control sequence \\foo";
    const result = parseLatexLog(sample);
    assert.equal(result.length, 1);
    assert.equal(result[0]?.severity, "error");
    assert.equal(result[0]?.file, "main.tex");
    assert.equal(result[0]?.line, 42);
  });

  it("extracts missing packages clearly", () => {
    const sample = [
      "! LaTeX Error: File `nonexistentpkg.sty' not found.",
      "l.7 \\usepackage{nonexistentpkg}",
    ].join("\n");
    const result = parseLatexLog(sample);
    assert.equal(result.length, 1);
    assert.equal(result[0]?.missingPackage, "nonexistentpkg.sty");
    assert.equal(result[0]?.line, 7);
    assert.match(result[0]?.message ?? "", /nonexistentpkg\.sty/);
  });

  it("parses latex warnings with line numbers", () => {
    const sample = "LaTeX Warning: Reference `fig:missing' on page 2 undefined on input line 19.";
    const result = parseLatexLog(sample);
    assert.equal(result.length, 1);
    assert.equal(result[0]?.severity, "warning");
    assert.equal(result[0]?.line, 19);
  });
});

describe("latex-outline parser", () => {
  it("extracts sections and labels while ignoring commented lines", () => {
    const tex = [
      "\\section{Introduction}",
      "% \\section{Commented Out}",
      "\\subsection{Motivation} \\label{sec:motivation}",
      "\\begin{equation}",
      "  E = mc^2 \\label{eq:einstein}",
      "\\end{equation}",
    ].join("\n");
    const outline = parseLatexOutline(tex);
    assert.deepEqual(
      outline.map((o) => [o.kind, o.title, o.line]),
      [
        ["section", "Introduction", 1],
        ["subsection", "Motivation", 3],
        ["label", "sec:motivation", 3],
        ["label", "eq:einstein", 5],
      ],
    );
    assert.deepEqual(extractLatexLabels(tex), ["eq:einstein", "sec:motivation"]);
  });

  it("extracts bib citation keys", () => {
    const bib = `
      @article{einstein1905,
        title={On the Electrodynamics},
      }
      @book{knuth1984tex,
        author={Donald Knuth},
      }
    `;
    assert.deepEqual(extractBibKeys(bib), ["einstein1905", "knuth1984tex"]);
  });
});

describe("diff-utils", () => {
  it("builds unified diff and counts added/removed lines", () => {
    const res = formatUnifiedDiff("main.tex", "a\nb\nc", "a\nB\nc\nd");
    assert.equal(res.addedLines, 2);
    assert.equal(res.removedLines, 1);
    assert.match(res.patch, /--- a\/main\.tex/);
    assert.match(res.patch, /\+\+\+ b\/main\.tex/);
    assert.match(res.patch, /-b/);
    assert.match(res.patch, /\+B/);
  });

  it("flags deletions and large removals as destructive", () => {
    assert.equal(isProposalDestructive("delete", "x", 1), true);
    assert.equal(isProposalDestructive("create", "", 0), false);
    assert.equal(isProposalDestructive("edit", "1\n2\n3\n4", 2), true);
    assert.equal(isProposalDestructive("edit", "1\n2\n3\n4\n5\n6\n7\n8\n9\n10", 1), false);
  });
});

describe("latex-document source-mapped parser & patcher", () => {
  it("parses preamble meta, headings, paragraphs, equations, lists, and tables with exact patch sync", () => {
    const src = [
      "\\documentclass{article}",
      "\\title{Old Title}",
      "\\author{Alice}",
      "\\begin{document}",
      "\\maketitle",
      "\\section{Intro} \\label{sec:intro}",
      "First paragraph with $x^2$.",
      "\\begin{equation}",
      "  E = mc^2",
      "  \\label{eq:e}",
      "\\end{equation}",
      "\\begin{itemize}",
      "  \\item Alpha",
      "  \\item Beta",
      "\\end{itemize}",
      "\\begin{table}[htbp]",
      "  \\caption{Scores}",
      "  \\begin{tabular}{lc}",
      "    \\hline",
      "    A & 1 \\\\",
      "    B & 2 \\\\",
      "    \\hline",
      "  \\end{tabular}",
      "\\end{table}",
      "\\end{document}",
    ].join("\n");

    const parsed = parseLatexDocument(src);
    assert.equal(parsed.hasDocumentEnv, true);
    assert.equal(parsed.meta.title?.value, "Old Title");
    assert.equal(parsed.meta.author?.value, "Alice");
    assert.deepEqual(
      parsed.blocks.map((b) => b.type),
      ["heading", "paragraph", "equation", "list", "table"],
    );

    // Edit title -> only \title{} changes, rest preserved verbatim
    const withNewTitle = applySourcePatch(
      src,
      parsed.meta.title!.innerRange,
      "Prism Clone Paper",
    );
    assert.match(withNewTitle, /\\title\{Prism Clone Paper\}/);
    assert.match(withNewTitle, /\\label\{eq:e\}/);

    // Edit heading -> preserves \label{sec:intro}
    const h = parsed.blocks[0] as HeadingBlock;
    const withNewHead = applySourcePatch(src, h.innerRange, "Overview");
    assert.match(withNewHead, /\\section\{Overview\} \\label\{sec:intro\}/);

    // Edit equation -> preserves \label{eq:e}
    const eq = parsed.blocks[2] as EquationBlock;
    assert.equal(eq.label, "eq:e");
    const withNewEq = replaceEquationContent(src, eq, "a^2 + b^2 = c^2");
    assert.match(withNewEq, /a\^2 \+ b\^2 = c\^2/);
    assert.match(withNewEq, /\\label\{eq:e\}/);

    // Edit list item
    const list = parsed.blocks[3] as ListBlock;
    assert.equal(list.items.length, 2);
    const withNewItem = applySourcePatch(src, list.items[1]!.range, "Gamma");
    assert.match(withNewItem, /\\item Gamma/);

    // Edit table cell
    const table = parsed.blocks[4] as TableBlock;
    assert.equal(table.caption, "Scores");
    assert.equal(table.rows.length, 2);
    assert.equal(table.rows[1]![1]!.text, "2");
    const withNewCell = applySourcePatch(src, table.rows[1]![1]!.range, "99");
    assert.match(withNewCell, /B & 99 \\\\/);
  });
});
