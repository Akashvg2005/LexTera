import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  normalizeProjectPath,
  parseLatexLog,
  type CompileDiagnostic,
  type CompileStatus,
} from "@lextera/shared";
import { unzipSync } from "fflate";

/**
 * Safely materializes an immutable snapshot ZIP into an isolated workspace dir,
 * validating every entry against path traversal before writing to disk.
 */
export async function extractSnapshotSafely(
  snapshotBuffer: Buffer,
  workspaceDir: string,
): Promise<string[]> {
  const entries = unzipSync(new Uint8Array(snapshotBuffer));
  const written: string[] = [];

  for (const [rawName, bytes] of Object.entries(entries)) {
    if (!rawName || rawName.endsWith("/")) continue;
    const safeRel = normalizeProjectPath(rawName);
    const destPath = path.resolve(workspaceDir, safeRel);
    const rootResolved = path.resolve(workspaceDir) + path.sep;
    if (!destPath.startsWith(rootResolved)) {
      throw new Error(`Snapshot entry escapes workspace: ${rawName}`);
    }
    await mkdir(path.dirname(destPath), { recursive: true });
    await writeFile(destPath, bytes);
    written.push(safeRel);
  }

  return written;
}

export interface CompileOptions {
  jobId: string;
  workRoot: string;
  mainFilePath: string;
  tectonicBin: string;
  cacheDir: string;
  timeoutMs: number;
  signal?: AbortSignal;
  /** Callback to materialize snapshot files safely into `workspaceDir`. */
  prepareWorkspace: (workspaceDir: string) => Promise<void>;
}

export interface CompileResult {
  status: CompileStatus;
  pdfBuffer: Buffer | null;
  logText: string;
  diagnostics: CompileDiagnostic[];
  durationMs: number;
  errorCode: string | null;
}

/**
 * Builds hardened Tectonic CLI arguments:
 * - `--only-cached`: strictly offline, uses pinned package bundle only
 * - `--untrusted`: disables shell-escape / unsafe operations
 * - `--keep-logs`: preserves log output for line-linked diagnostics
 */
export function buildTectonicArgs(
  mainFilePath: string,
  outDir: string,
): string[] {
  const safeMain = normalizeProjectPath(mainFilePath);
  return [
    "-X",
    "compile",
    safeMain,
    "--only-cached",
    "--untrusted",
    "--keep-logs",
    "--outdir",
    outDir,
  ];
}

/**
 * Executes the 3-stage compilation pipeline (PRD §9):
 * 1. Prepare ephemeral workspace from immutable snapshot.
 * 2. Run Tectonic offline with strict timeout and cancellation support.
 * 3. Parse logs, capture PDF artifact, and unconditionally clean up workspace.
 */
export async function runCompilePipeline(
  options: CompileOptions,
): Promise<CompileResult> {
  const start = performance.now();
  const safeMain = normalizeProjectPath(options.mainFilePath);
  const workspaceDir = await mkdtemp(path.join(options.workRoot, `job-${options.jobId}-`));
  const outDir = path.join(workspaceDir, ".lextera-out");

  try {
    await options.prepareWorkspace(workspaceDir);

    const args = buildTectonicArgs(safeMain, outDir);
    const execResult = await runProcess(options.tectonicBin, args, {
      cwd: workspaceDir,
      timeoutMs: options.timeoutMs,
      signal: options.signal,
      env: {
        PATH: process.env["PATH"] ?? "/usr/local/bin:/usr/bin:/bin",
        HOME: workspaceDir,
        XDG_CACHE_HOME: options.cacheDir,
        // Guard against proxy/network hints inside the compile subprocess.
        NO_PROXY: "*",
      },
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
      const hasMissingPkg = diagnostics.some((d) => d.missingPackage !== null);
      return {
        status: "failed",
        pdfBuffer: null,
        logText,
        diagnostics,
        durationMs,
        errorCode: hasMissingPkg ? "MISSING_PACKAGE" : "COMPILE_FAILED",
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
    // PRD §9: Workspaces are cleaned up after every job unconditionally.
    await rm(workspaceDir, { recursive: true, force: true });
  }
}

interface ProcessExecResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  cancelled: boolean;
}

function runProcess(
  command: string,
  args: string[],
  options: {
    cwd: string;
    timeoutMs: number;
    signal?: AbortSignal;
    env: NodeJS.ProcessEnv;
  },
): Promise<ProcessExecResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const maxLogBytes = 2 * 1024 * 1024;
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let cancelled = false;

    const killChild = () => {
      if (!child.killed) {
        child.kill("SIGKILL");
      }
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killChild();
    }, options.timeoutMs);

    const onAbort = () => {
      cancelled = true;
      killChild();
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    child.stdout.on("data", (chunk: Buffer) => {
      if (stdout.length < maxLogBytes) {
        stdout += chunk.toString("utf8");
      }
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < maxLogBytes) {
        stderr += chunk.toString("utf8");
      }
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      reject(err);
    });

    child.on("close", (exitCode) => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      resolve({ exitCode, stdout, stderr, timedOut, cancelled });
    });
  });
}
