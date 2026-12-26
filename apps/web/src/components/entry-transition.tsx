"use client";

import { useCallback, useEffect, useState } from "react";

interface EntryTransitionProps {
  children: React.ReactNode;
}

/**
 * Calm, fast logo transition (~1.2s) that hands off cleanly into the entry page.
 * Respects prefers-reduced-motion and skips on click or Escape.
 */
export function EntryTransition({ children }: EntryTransitionProps) {
  const [phase, setPhase] = useState<"intro" | "exiting" | "done">("intro");
  const [runKey, setRunKey] = useState(0);

  const start = useCallback(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      setPhase("done");
      return () => {};
    }

    setPhase("intro");
    const exitTimer = setTimeout(() => setPhase("exiting"), 820);
    const doneTimer = setTimeout(() => setPhase("done"), 1200);
    return () => {
      clearTimeout(exitTimer);
      clearTimeout(doneTimer);
    };
  }, []);

  useEffect(() => {
    const cleanup = start();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setPhase("done");
    }
    function onReplay() {
      setRunKey((k) => k + 1);
    }

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("lextera:replay-intro", onReplay);
    return () => {
      cleanup();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("lextera:replay-intro", onReplay);
    };
  }, [runKey, start]);

  return (
    <>
      {phase !== "done" && (
        <div
          key={runKey}
          role="presentation"
          onClick={() => setPhase("exiting")}
          className={`fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-center bg-[#0b0c0f] text-white ${
            phase === "exiting"
              ? "animate-lextera-splash-lift pointer-events-none"
              : ""
          }`}
        >
          <div className="animate-lextera-mark-enter h-20 w-20 overflow-hidden rounded-2xl border border-white/10 bg-[#0b0c0f] p-1.5">
            <img
              src="/brand/logo-mark.png"
              alt="LexTera"
              className="h-full w-full scale-[1.2] object-contain"
            />
          </div>
          <p className="animate-lextera-label-enter mt-4 text-lg font-semibold tracking-tight text-white">
            LexTera
          </p>
        </div>
      )}

      <div
        className={phase === "intro" ? "opacity-0" : "animate-lextera-page-settle"}
      >
        {children}
      </div>
    </>
  );
}

export function ReplayIntroButton() {
  return (
    <button
      type="button"
      onClick={() => {
        window.scrollTo({ top: 0, behavior: "smooth" });
        window.dispatchEvent(new Event("lextera:replay-intro"));
      }}
      className="text-xs text-slate-500 transition hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
    >
      Replay intro
    </button>
  );
}
