import type { CompileDiagnostic } from "./schemas.js";

const MISSING_FILE_RE =
  /!\s*LaTeX Error:\s*File [`']([^`']+)[''] not found/i;
const TECTONIC_ERROR_RE = /^error:\s*(.+?):(\d+):\s*(.+)$/i;
const TECTONIC_WARN_RE = /^warning:\s*(.+?)(?::(\d+))?:\s*(.+)$/i;
const TEX_ERROR_LINE_RE = /^l\.(\d+)\b/;
const LATEX_ERROR_RE = /^!\s*(.+)$/;
const LATEX_WARNING_RE = /^(?:LaTeX|Package\s+[^\s]+)\s+Warning:\s*(.+)$/i;

/**
 * Parses Tectonic/TeX log output into structured diagnostics with optional
 * file/line links and explicit missing-package extraction (PRD §7.4, §9).
 */
export function parseLatexLog(logText: string): CompileDiagnostic[] {
  const lines = logText.split(/\r?\n/);
  const diagnostics: CompileDiagnostic[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Tectonic single-line error: "error: main.tex:12: Undefined control sequence"
    const tErr = TECTONIC_ERROR_RE.exec(trimmed);
    if (tErr) {
      const file = tErr[1] ?? null;
      const lineNo = tErr[2] ? Number.parseInt(tErr[2], 10) : null;
      const msg = tErr[3] ?? trimmed;
      diagnostics.push({
        severity: "error",
        file,
        line: Number.isFinite(lineNo) ? lineNo : null,
        message: msg,
        missingPackage: extractMissingPackage(msg),
        raw: trimmed,
      });
      continue;
    }

    // Standard TeX "!" error block
    const lErr = LATEX_ERROR_RE.exec(trimmed);
    if (lErr) {
      let lineNo: number | null = null;
      for (let j = i + 1; j < Math.min(i + 5, lines.length); j += 1) {
        const nextLine = (lines[j] ?? "").trim();
        const lineMatch = TEX_ERROR_LINE_RE.exec(nextLine);
        if (lineMatch && lineMatch[1]) {
          lineNo = Number.parseInt(lineMatch[1], 10);
          break;
        }
      }
      const missingMatch = MISSING_FILE_RE.exec(trimmed);
      const missingPkg = missingMatch?.[1] ?? extractMissingPackage(trimmed);
      const msg = missingPkg
        ? `Missing package or file in supported bundle: ${missingPkg}`
        : (lErr[1] ?? trimmed);

      diagnostics.push({
        severity: "error",
        file: null,
        line: lineNo,
        message: msg,
        missingPackage: missingPkg,
        raw: trimmed,
      });
      continue;
    }

    // Tectonic warning
    const tWarn = TECTONIC_WARN_RE.exec(trimmed);
    if (tWarn) {
      const file = tWarn[1] ?? null;
      const lineNo = tWarn[2] ? Number.parseInt(tWarn[2], 10) : null;
      const msg = tWarn[3] ?? trimmed;
      diagnostics.push({
        severity: "warning",
        file,
        line: Number.isFinite(lineNo) ? lineNo : null,
        message: msg,
        missingPackage: null,
        raw: trimmed,
      });
      continue;
    }

    // Classic LaTeX / Package warning
    const lWarn = LATEX_WARNING_RE.exec(trimmed);
    if (lWarn) {
      const lineNumMatch = /on input line (\d+)/i.exec(trimmed);
      const lineNo = lineNumMatch?.[1]
        ? Number.parseInt(lineNumMatch[1], 10)
        : null;
      diagnostics.push({
        severity: "warning",
        file: null,
        line: lineNo,
        message: trimmed,
        missingPackage: null,
        raw: trimmed,
      });
    }
  }

  return diagnostics;
}

function extractMissingPackage(message: string): string | null {
  const fileMatch = /File [`']([^`']+\.(?:sty|cls|def|cfg|fd))[''] not found/i.exec(
    message,
  );
  if (fileMatch?.[1]) return fileMatch[1];

  const tectonicMiss = /cannot open (?:file )?[`']?([^\s'`]+\.(?:sty|cls))['`]?/i.exec(
    message,
  );
  if (tectonicMiss?.[1]) return tectonicMiss[1];

  return null;
}
