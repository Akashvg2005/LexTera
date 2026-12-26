import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { normalizeProjectPath, parseLatexLog } from "@lextera/shared";
import { unzipSync } from "fflate";
import type { LocalCompileExecutor } from "./compile-service.js";

export interface LocalTectonicOptions {
  tectonicBin: string;
  timeoutMs: number;
  onlyCached: boolean;
}

/**
 * Local-development-only Tectonic executor used when `QUEUE_MODE=memory` and
 * `LOCAL_TECTONIC_ENABLED=true`.
 *
 * Optimizations for snappy local editing:
 * - Warm per-project build cache directory (reuses `.aux`/`.toc`/`.bbl`/`.xdv`)
 * - `--reruns 0` in `draft` mode (single pass for auto-compile, 2-3x faster)
 * - Optional `--only-cached` flag to skip network round-trips once warmed
 * - Strictly forbidden in production (`NODE_ENV=production` refuses startup).
 */
export function createLocalTectonicExecutor(
  options: LocalTectonicOptions,
): LocalCompileExecutor {
  const cacheRoot = path.join(os.tmpdir(), "lextera-build-cache");

  return async (ctx) => {
    const start = performance.now();
    const safeMain = normalizeProjectPath(ctx.mainFilePath);
    const safeProjectId = ctx.job.projectId.replace(/[^a-zA-Z0-9_-]/g, "");
    const projectDir = path.join(cacheRoot, safeProjectId);
    const workspaceDir = path.join(projectDir, `src-${ctx.job.id}`);
    const outDir = path.join(projectDir, "out");

    try {
      await mkdir(workspaceDir, { recursive: true });
      await mkdir(outDir, { recursive: true });

      const entries = unzipSync(new Uint8Array(ctx.snapshotBuffer));
      const rootResolved = path.resolve(workspaceDir) + path.sep;

      for (const [rawName, bytes] of Object.entries(entries)) {
        if (!rawName || rawName.endsWith("/")) continue;
        const safeRel = normalizeProjectPath(rawName);
        const dest = path.resolve(workspaceDir, safeRel);
        if (!dest.startsWith(rootResolved)) {
          throw new Error(`Snapshot entry escapes workspace: ${rawName}`);
        }
        await mkdir(path.dirname(dest), { recursive: true });
        await writeFile(dest, bytes);
      }

      const args = [
        "-X",
        "compile",
        safeMain,
        "--untrusted",
        "--keep-logs",
        "--keep-intermediates",
        ...(ctx.mode === "draft" ? ["--reruns", "0"] : []),
        ...(options.onlyCached ? ["--only-cached"] : []),
        "--outdir",
        outDir,
      ];

      const execResult = await runSubprocess(options.tectonicBin, args, {
        cwd: workspaceDir,
        timeoutMs: options.timeoutMs,
        signal: ctx.signal,
      });

      const durationMs = Math.round(performance.now() - start);
      const logText = [execResult.stdout, execResult.stderr]
        .filter(Boolean)
        .join("\n");
      const diagnostics = parseLatexLog(logText);

      if (execResult.cancelled) {
        return {
          status: "cancelled",
          pdfBuffer: null,
          logText,
          diagnostics,
          durationMs,
          errorCode: "CANCELLED",
        };
      }
      if (execResult.timedOut) {
        return {
          status: "timeout",
          pdfBuffer: null,
          logText,
          diagnostics,
          durationMs,
          errorCode: "TIMEOUT",
        };
      }
      if (execResult.exitCode !== 0) {
        const hasMissing = diagnostics.some((d) => d.missingPackage !== null);
        return {
          status: "failed",
          pdfBuffer: null,
          logText,
          diagnostics,
          durationMs,
          errorCode: hasMissing ? "MISSING_PACKAGE" : "COMPILE_FAILED",
        };
      }

      const pdfName = `${path.basename(safeMain, path.extname(safeMain))}.pdf`;
      const pdfBuffer = await readFile(path.join(outDir, pdfName));
      const hasWarnings = diagnostics.some((d) => d.severity === "warning");

      return {
        status: hasWarnings ? "warning" : "success",
        pdfBuffer,
        logText,
        diagnostics,
        durationMs,
        errorCode: null,
      };
    } finally {
      // Remove immutable source snapshot immediately; keep warm `out/` intermediates.
      await rm(workspaceDir, { recursive: true, force: true });
    }
  };
}

function runSubprocess(
  command: string,
  args: string[],
  options: { cwd: string; timeoutMs: number; signal: AbortSignal },
): Promise<{
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  cancelled: boolean;
}> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    const maxLogBytes = 2 * 1024 * 1024;
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let cancelled = false;

    const kill = () => {
      if (!child.killed) child.kill();
    };

    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, options.timeoutMs);

    const onAbort = () => {
      cancelled = true;
      kill();
    };
    options.signal.addEventListener("abort", onAbort, { once: true });

    child.stdout.on("data", (chunk: Buffer) => {
      if (stdout.length < maxLogBytes) stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < maxLogBytes) stderr += chunk.toString("utf8");
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      options.signal.removeEventListener("abort", onAbort);
      reject(err);
    });

    child.on("close", (exitCode) => {
      clearTimeout(timer);
      options.signal.removeEventListener("abort", onAbort);
      resolve({ exitCode, stdout, stderr, timedOut, cancelled });
    });
  });
}
