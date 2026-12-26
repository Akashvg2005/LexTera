"use client";

import { useEffect, useState } from "react";

interface EntryTransitionProps {
  children: React.ReactNode;
}

/**
 * Animated logo splash that smoothly reveals the LexTera Σ mark, wordmark,
 * and glowing orbit pulse, then dissolves directly into the entry page.
 * Click anywhere or press Escape to skip immediately.
 */
export function EntryTransition({ children }: EntryTransitionProps) {
  const [phase, setPhase] = useState<"intro" | "exiting" | "done">("intro");

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      setPhase("done");
      return;
    }

    const exitTimer = setTimeout(() => setPhase("exiting"), 1350);
    const doneTimer = setTimeout(() => setPhase("done"), 1980);

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        clearTimeout(exitTimer);
        clearTimeout(doneTimer);
        setPhase("done");
      }
    }
    window.addEventListener("keydown", onKeyDown);

    return () => {
      clearTimeout(exitTimer);
      clearTimeout(doneTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <>
      {phase !== "done" && (
        <div
          role="presentation"
          onClick={() => setPhase("exiting")}
          className={`fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-center bg-[#090d18] text-white ${
            phase === "exiting" ? "animate-lextera-splash-out pointer-events-none" : ""
          }`}
        >
          {/* Ambient radial glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute h-[420px] w-[420px] rounded-full bg-gradient-to-tr from-violet-600/30 via-blue-500/20 to-cyan-400/30 blur-3xl"
          />

          {/* Orbiting energy ring + glowing Σ mark */}
          <div className="relative flex h-36 w-36 items-center justify-center sm:h-40 sm:w-40">
            <span
              aria-hidden="true"
              className="animate-lextera-ring-pulse absolute inset-0 rounded-full border border-cyan-400/50"
            />
            <span
              aria-hidden="true"
              className="animate-lextera-ring-pulse absolute inset-3 rounded-full border border-violet-400/40"
              style={{ animationDelay: "0.35s" }}
            />
            <div className="animate-lextera-logo-in relative h-32 w-32 overflow-hidden rounded-[1.9rem] border border-white/15 bg-[#090d18] p-2 shadow-2xl shadow-cyan-500/25 sm:h-36 sm:w-36">
              <img
                src="/brand/logo-mark.png"
                alt="LexTera"
                className="h-full w-full scale-[1.24] object-contain"
              />
            </div>
          </div>

          {/* Animated wordmark */}
          <div className="animate-lextera-wordmark-in mt-7 text-center">
            <p className="text-3xl font-bold sm:text-4xl">
              Lex
              <span className="bg-gradient-to-r from-violet-400 via-blue-400 to-cyan-300 bg-clip-text text-transparent">
                Tera
              </span>
            </p>
            <div className="animate-lextera-shimmer-bar mx-auto mt-2.5 h-0.5 w-36 rounded-full bg-gradient-to-r from-violet-500 via-blue-400 to-cyan-300" />
            <p className="mt-2.5 text-[11px] font-medium uppercase tracking-[0.26em] text-slate-400">
              AI-Native LaTeX Workspace
            </p>
          </div>
        </div>
      )}

      <div
        className={
          phase === "intro"
            ? "opacity-0"
            : "animate-lextera-hero-enter"
        }
      >
        {children}
      </div>
    </>
  );
}
