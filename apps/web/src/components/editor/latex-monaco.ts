import type { Monaco } from "@monaco-editor/react";
import type * as MonacoTypes from "monaco-editor";

let registered = false;
let completionDisposable: { dispose: () => void } | null = null;

const COMMON_COMMANDS: Array<{ label: string; insert: string; doc: string }> = [
  { label: "\\section", insert: "\\section{${1:Title}}", doc: "Section heading" },
  { label: "\\subsection", insert: "\\subsection{${1:Title}}", doc: "Subsection heading" },
  { label: "\\subsubsection", insert: "\\subsubsection{${1:Title}}", doc: "Subsubsection heading" },
  { label: "\\chapter", insert: "\\chapter{${1:Title}}", doc: "Chapter heading" },
  { label: "\\label", insert: "\\label{${1:key}}", doc: "Reference label" },
  { label: "\\ref", insert: "\\ref{${1:key}}", doc: "Cross-reference" },
  { label: "\\eqref", insert: "\\eqref{${1:eq:key}}", doc: "Equation reference" },
  { label: "\\cite", insert: "\\cite{${1:key}}", doc: "Bibliography citation" },
  { label: "\\usepackage", insert: "\\usepackage{${1:package}}", doc: "Load LaTeX package" },
  { label: "\\input", insert: "\\input{${1:file}}", doc: "Inline another .tex file" },
  { label: "\\include", insert: "\\include{${1:file}}", doc: "Include chapter file" },
  { label: "\\includegraphics", insert: "\\includegraphics[width=${1:0.8}\\textwidth]{${2:image}}", doc: "Embed image" },
  { label: "\\textbf", insert: "\\textbf{${1:text}}", doc: "Bold text" },
  { label: "\\textit", insert: "\\textit{${1:text}}", doc: "Italic text" },
  { label: "\\emph", insert: "\\emph{${1:text}}", doc: "Emphasized text" },
  { label: "\\frac", insert: "\\frac{${1:num}}{${2:den}}", doc: "Fraction" },
  { label: "\\sum", insert: "\\sum_{${1:i=1}}^{${2:n}} ", doc: "Summation" },
  { label: "\\int", insert: "\\int_{${1:a}}^{${2:b}} ", doc: "Integral" },
  { label: "\\begin{equation}", insert: "\\begin{equation}\n\t$0\n\\end{equation}", doc: "Numbered equation" },
  { label: "\\begin{align}", insert: "\\begin{align}\n\t$0\n\\end{align}", doc: "Aligned equations" },
  { label: "\\begin{figure}", insert: "\\begin{figure}[htbp]\n\t\\centering\n\t\\includegraphics[width=0.8\\textwidth]{${1:path}}\n\t\\caption{${2:Caption}}\n\t\\label{fig:${3:key}}\n\\end{figure}", doc: "Figure float" },
  { label: "\\begin{table}", insert: "\\begin{table}[htbp]\n\t\\centering\n\t\\caption{${1:Caption}}\n\t\\label{tab:${2:key}}\n\t\\begin{tabular}{${3:lcc}}\n\t\t\\hline\n\t\t$0 \\\\\n\t\t\\hline\n\t\\end{tabular}\n\\end{table}", doc: "Table float" },
  { label: "\\begin{itemize}", insert: "\\begin{itemize}\n\t\\item $0\n\\end{itemize}", doc: "Bulleted list" },
  { label: "\\begin{enumerate}", insert: "\\begin{enumerate}\n\t\\item $0\n\\end{enumerate}", doc: "Numbered list" },
];

export interface DynamicCompletionSources {
  labels: () => string[];
  bibKeys: () => string[];
}

export function registerLatexLanguage(
  monaco: Monaco,
  sources: DynamicCompletionSources,
) {
  if (!registered) {
    registered = true;

    monaco.languages.register({
      id: "latex",
      extensions: [".tex", ".sty", ".cls", ".dtx", ".bib"],
      aliases: ["LaTeX", "latex", "TeX"],
    });

    monaco.languages.setLanguageConfiguration("latex", {
      comments: { lineComment: "%" },
      brackets: [
        ["{", "}"],
        ["[", "]"],
        ["(", ")"],
      ],
      autoClosingPairs: [
        { open: "{", close: "}" },
        { open: "[", close: "]" },
        { open: "(", close: ")" },
        { open: "$", close: "$" },
        { open: "`", close: "'" },
      ],
      surroundingPairs: [
        { open: "{", close: "}" },
        { open: "[", close: "]" },
        { open: "(", close: ")" },
        { open: "$", close: "$" },
      ],
    });

    monaco.languages.setMonarchTokensProvider("latex", {
      tokenizer: {
        root: [
          [/%.*$/, "comment"],
          [/\\begin\{[^}]+\}|\\end\{[^}]+\}/, "keyword"],
          [/\\[a-zA-Z@]+\*?/, "tag"],
          [/\\[^a-zA-Z]/, "tag"],
          [/\$\$/, { token: "string.math", next: "@displayMath" }],
          [/\$/, { token: "string.math", next: "@inlineMath" }],
          [/[{}()\[\]]/, "delimiter.bracket"],
          [/\b\d+(\.\d+)?\b/, "number"],
        ],
        inlineMath: [
          [/\\\$/, "string.math"],
          [/\$/, { token: "string.math", next: "@pop" }],
          [/\\[a-zA-Z@]+/, "type.identifier"],
          [/./, "string.math"],
        ],
        displayMath: [
          [/\$\$/, { token: "string.math", next: "@pop" }],
          [/\\[a-zA-Z@]+/, "type.identifier"],
          [/./, "string.math"],
        ],
      },
    });

    monaco.editor.defineTheme("lextera-light", {
      base: "vs",
      inherit: true,
      rules: [
        { token: "comment", foreground: "64748b", fontStyle: "italic" },
        { token: "keyword", foreground: "4f46e5", fontStyle: "bold" },
        { token: "tag", foreground: "0369a1" },
        { token: "string.math", foreground: "0f766e" },
        { token: "type.identifier", foreground: "7c3aed" },
      ],
      colors: {
        "editor.background": "#ffffff",
        "editor.lineHighlightBackground": "#f1f5f9",
      },
    });

    monaco.editor.defineTheme("lextera-dark", {
      base: "vs-dark",
      inherit: true,
      rules: [
        { token: "comment", foreground: "64748b", fontStyle: "italic" },
        { token: "keyword", foreground: "818cf8", fontStyle: "bold" },
        { token: "tag", foreground: "38bdf8" },
        { token: "string.math", foreground: "2dd4bf" },
        { token: "type.identifier", foreground: "c084fc" },
      ],
      colors: {
        "editor.background": "#020617",
        "editor.lineHighlightBackground": "#0f172a",
      },
    });
  }

  // Refresh dynamic completion provider with latest project labels & bib keys.
  completionDisposable?.dispose();
  completionDisposable = monaco.languages.registerCompletionItemProvider(
    "latex",
    {
      triggerCharacters: ["\\", "{"],
      provideCompletionItems(
        model: MonacoTypes.editor.ITextModel,
        position: MonacoTypes.Position,
      ) {
        const linePrefix = model.getValueInRange({
          startLineNumber: position.lineNumber,
          startColumn: 1,
          endLineNumber: position.lineNumber,
          endColumn: position.column,
        });

        const word = model.getWordUntilPosition(position);
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn,
        };

        // Inside \ref{...} or \eqref{...}
        if (/\\(?:eq|page|auto)?ref\{[^}]*$/.test(linePrefix)) {
          return {
            suggestions: sources.labels().map((label) => ({
              label,
              kind: monaco.languages.CompletionItemKind.Reference,
              insertText: label,
              detail: "Project label",
              range,
            })),
          };
        }

        // Inside \cite{...}
        if (/\\cite[a-z]*\{[^}]*$/.test(linePrefix)) {
          return {
            suggestions: sources.bibKeys().map((key) => ({
              label: key,
              kind: monaco.languages.CompletionItemKind.Value,
              insertText: key,
              detail: "Bibliography entry",
              range,
            })),
          };
        }

        // Command completion
        const slashIdx = linePrefix.lastIndexOf("\\");
        const cmdRange =
          slashIdx !== -1
            ? {
                startLineNumber: position.lineNumber,
                endLineNumber: position.lineNumber,
                startColumn: slashIdx + 1,
                endColumn: position.column,
              }
            : range;

        return {
          suggestions: COMMON_COMMANDS.map((cmd) => ({
            label: cmd.label,
            kind: monaco.languages.CompletionItemKind.Snippet,
            insertText: cmd.insert,
            insertTextRules:
              monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            detail: cmd.doc,
            range: cmdRange,
          })),
        };
      },
    },
  );
}
