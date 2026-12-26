"use client";

import type { CompileJobRecord } from "@lextera/shared";
import { Download, FileText, Loader2, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface PdfPreviewPaneProps {
  job: CompileJobRecord | null;
  pdfBytes: Uint8Array | null;
  compiling: boolean;
  onDownloadPdf?: () => void;
}

const STATUS_BADGE: Record<CompileJobRecord["status"], string> = {
  queued: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  preparing: "bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
  compiling: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300",
  success: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
  warning: "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
  failed: "bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300",
  cancelled: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  timeout: "bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-300",
};

/**
 * PDF.js continuous-scroll viewer with zoom controls and preserved scroll
 * position across recompiles (PRD §7.4).
 */
export function PdfPreviewPane({
  job,
  pdfBytes,
  compiling,
  onDownloadPdf,
}: PdfPreviewPaneProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1.1);
  const [numPages, setNumPages] = useState(0);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    if (!pdfBytes || pdfBytes.byteLength === 0) {
      host.innerHTML = "";
      setNumPages(0);
      setRenderError(null);
      return;
    }

    let cancelled = false;
    const savedScrollTop = scrollRef.current?.scrollTop ?? 0;

    async function render() {
      setRenderError(null);
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/build/pdf.worker.min.mjs",
          import.meta.url,
        ).toString();

        const loadingTask = pdfjs.getDocument({ data: pdfBytes!.slice() });
        const doc = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy();
          return;
        }

        setNumPages(doc.numPages);
        const frag = document.createDocumentFragment();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        for (let pageNo = 1; pageNo <= doc.numPages; pageNo += 1) {
          const page = await doc.getPage(pageNo);
          if (cancelled) return;
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement("canvas");
          canvas.width = Math.floor(viewport.width * dpr);
          canvas.height = Math.floor(viewport.height * dpr);
          canvas.style.width = `${Math.floor(viewport.width)}px`;
          canvas.style.height = `${Math.floor(viewport.height)}px`;
          canvas.className =
            "mx-auto mb-4 rounded border border-slate-300 bg-white shadow-sm dark:border-slate-700";

          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.scale(dpr, dpr);
            await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          }
          frag.appendChild(canvas);
        }

        if (!cancelled && canvasHostRef.current) {
          canvasHostRef.current.innerHTML = "";
          canvasHostRef.current.appendChild(frag);
          requestAnimationFrame(() => {
            if (scrollRef.current) {
              scrollRef.current.scrollTop = savedScrollTop;
            }
          });
        }
        await loadingTask.destroy();
      } catch (err) {
        if (!cancelled) {
          setRenderError(
            err instanceof Error ? err.message : "Could not render PDF.",
          );
        }
      }
    }

    void render();
    return () => {
      cancelled = true;
    };
  }, [pdfBytes, scale]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-slate-200 px-3 text-xs dark:border-slate-800">
        <div className="flex items-center gap-2">
          {job ? (
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${STATUS_BADGE[job.status]}`}
            >
              {job.status}
            </span>
          ) : (
            <span className="text-[11px] text-slate-400">Not compiled</span>
          )}
          {numPages > 0 && (
            <span className="text-[11px] text-slate-500">
              {numPages} page{numPages === 1 ? "" : "s"}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => setScale((s) => Math.max(0.5, Number((s - 0.15).toFixed(2))))}
            className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-10 text-center text-[11px] text-slate-600 dark:text-slate-300">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => setScale((s) => Math.min(2.5, Number((s + 0.15).toFixed(2))))}
            className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          {pdfBytes && onDownloadPdf && (
            <button
              type="button"
              aria-label="Download compiled PDF"
              onClick={onDownloadPdf}
              className="ml-1 rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div
        ref={scrollRef}
        className="relative flex-1 overflow-auto bg-slate-100 p-4 dark:bg-slate-950"
      >
        {compiling && (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-800 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            <span>
              {job?.status === "preparing"
                ? "Preparing snapshot..."
                : job?.status === "compiling"
                  ? "Compiling with Tectonic..."
                  : "Queued..."}
            </span>
          </div>
        )}

        {renderError && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300"
          >
            PDF render error: {renderError}
          </div>
        )}

        <div ref={canvasHostRef} />

        {!pdfBytes && !compiling && (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs text-slate-500">
            <FileText className="mb-3 h-8 w-8 text-slate-400" aria-hidden="true" />
            <p className="font-medium text-slate-700 dark:text-slate-300">
              {job?.status === "failed"
                ? "Compile failed"
                : job?.status === "timeout"
                  ? "Compile timed out"
                  : job?.status === "cancelled"
                    ? "Compile cancelled"
                    : "No PDF yet"}
            </p>
            <p className="mt-1 max-w-xs">
              {job?.errorCode === "WORKER_UNAVAILABLE"
                ? "Start Docker Compose and apps/worker (QUEUE_MODE=redis) to run isolated Tectonic compiles."
                : "Click Compile (Ctrl/Cmd+Enter) to generate a PDF snapshot."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
