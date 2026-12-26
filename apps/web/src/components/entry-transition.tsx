"use client";

import { useCallback, useEffect, useState } from "react";

interface EntryTransitionProps {
  children: React.ReactNode;
}

const DRIFTING_GLYPHS = [
  { text: "∫ f(x)dx", top: "18%", left: "14%", delay: "0s" },
  { text: "∇·E = ρ/ε₀", top: "24%", right: "13%", delay: "0.7s" },
  { text: "\\begin{proof}", bottom: "26%", left: "11%", delay: "1.1s" },
  { text: "E² = (pc)² + (mc²)²", bottom: "21%", right: "12%", delay: "0.4s" },
  { text: "∑ n⁻² = π²/6", top: "48%", left: "6%", delay: "1.6s" },
  { text: "\\cite{knuth84}", top: "52%", right: "7%", delay: "0.9s" },
];

/**
 * Full-screen cinematic logo intro that transitions via an upward curtain
 * reveal directly into the landing page. Replayable anytime via the custom
 * window event `lextera:replay-intro`.
 */
export function EntryTransition({ children }: EntryTransitionProps) {
  const [phase, setPhase] = useState<"intro" | "exiting" | "done">("intro");
  const [runKey, setRunKey] = useState(0);

  const playSequence = useCallback(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      setPhase("done");
      return () => {};
    }

    setPhase("intro");
    const exitTimer = setTimeout(() => setPhase("exiting"), 1380);
    const doneTimer = setTimeout(() => setPhase("done"), 2080);
    return () => {
      clearTimeout(exitTimer);
      clearTimeout(doneTimer);
    };
  }, []);

  useEffect(() => {
    const cleanup = playSequence();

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
  }, [playSequence, runKey]);

  return (
    <>
      {phase !== "done" && (
        <div
          key={runKey}
          role="presentation"
          onClick={() => setPhase("exiting")}
          className={`fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-center overflow-hidden bg-[#070a12] text-white ${
            phase === "exiting"
              ? "animate-lextera-curtain-exit pointer-events-none"
              : ""
          }`}
        >
          {/* Architectural grid + ambient glow */}
          <div
            aria-hidden="true"
            className="bg-lextera-grid-dark pointer-events-none absolute inset-0 opacity-60"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute h-[520px] w-[520px] rounded-full bg-gradient-to-tr from-violet-600/30 via-blue-500/20 to-cyan-400/25 blur-3xl"
          />

          {/* Faint drifting LaTeX symbols */}
          <div aria-hidden="true" className="pointer-events-none hidden sm:block">
            {DRIFTING_GLYPHS.map((g) => (
              <span
                key={g.text}
                style={{
                  top: g.top,
                  left: g.left,
                  right: g.right,
                  bottom: g.bottom,
                  animationDelay: g.delay,
                }}
                className="animate-lextera-glyph absolute font-mono text-xs text-cyan-200/70"
              >
                {g.text}
              </span>
            ))}
          </div>

          {/* Dual spinning orbit arcs + glowing Σ mark */}
          <div className="relative flex h-44 w-44 items-center justify-center">
            <span
              aria-hidden="true"
              className="animate-lextera-ring-pulse absolute inset-0 rounded-full border border-cyan-400/40"
            />
            <span
              aria-hidden="true"
              className="animate-lextera-orbit absolute -inset-3 rounded-full border border-transparent border-t-cyan-400/80 border-r-violet-400/40"
            />
            <span
              aria-hidden="true"
              className="animate-lextera-orbit-rev absolute -inset-7 rounded-full border border-transparent border-b-violet-500/50 border-l-blue-400/30"
            />
            <div className="animate-lextera-logo-in relative h-32 w-32 overflow-hidden rounded-[2rem] border border-white/15 bg-[#070a12] p-2 shadow-2xl shadow-cyan-500/25 sm:h-36 sm:w-36">
              <img
                src="/brand/logo-mark.png"
                alt="LexTera"
                className="h-full w-full scale-[1.24] object-contain"
              />
            </div>
          </div>

          {/* Wordmark & thin progress beam */}
          <div className="animate-lextera-wordmark-in relative z-10 mt-9 text-center">
            <p className="text-4xl font-bold tracking-tight">
              Lex
              <span className="bg-gradient-to-r from-violet-400 via-blue-400 to-cyan-300 bg-clip-text text-transparent">
                Tera
              </span>
            </p>
            <p className="mt-1.5 text-[11px] font-medium uppercase tracking-[0.28em] text-slate-400">
              Write science. Not syntax.
            </p>
            <div className="mx-auto mt-5 h-[2px] w-44 overflow-hidden rounded-full bg-white/10">
              <div className="animate-lextera-progress h-full w-full bg-gradient-to-r from-violet-500 via-blue-400 to-cyan-300" />
            </div>
            <p className="mt-3 text-[10px] tracking-widest text-slate-500 uppercase">
              Click or press Esc to skip
            </p>
          </div>
        </div>
      )}

      <div
        className={
          phase === "intro" ? "opacity-0" : "animate-lextera-hero-rise"
        }
      >
        {children}
      </div>
    </>
  );
}

/** Tiny footer button to replay the intro transition anytime. */
export function ReplayIntroButton() {
  return (
    <button
      type="button"
      onClick={() => {
        window.scrollTo({ top: 0, behavior: "smooth" });
        window.dispatchEvent(new Event("lextera:replay-intro"));
      }}
      className="rounded-md px-2 py-1 text-xs text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
    >
      Replay intro
    </button>
  );
}
