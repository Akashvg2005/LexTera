"use client";

import {
  BookOpen,
  Check,
  Code2,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import { useState } from "react";

/**
 * Interactive mini-workspace embedded directly on the landing page so visitors
 * immediately experience bidirectional Visual Paper <-> LaTeX sync AND the
 * independent AI Assistant diff-review window.
 */
export function InteractiveWorkspacePreview() {
  const [title, setTitle] = useState("Quantum Relativistic Dispersion");
  const [appliedAi, setAppliedAi] = useState(false);

  const equationLatex = appliedAi
    ? "E^2 = (pc)^2 + (mc^2)^2"
    : "E = mc^2";

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl shadow-indigo-500/15 dark:border-slate-800 dark:bg-[#0b0f19] dark:shadow-cyan-500/10">
      {/* Window Chrome */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/80">
        <div className="flex items-center gap-2">
          <span className="flex gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
          </span>
          <span className="ml-2 font-mono text-[11px] text-slate-500">
            dispersion-paper / main.tex
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-[10px] font-medium">
          <span className="rounded-md bg-blue-500/10 px-2 py-0.5 text-blue-600 dark:text-blue-300">
            Code
          </span>
          <span className="rounded-md bg-cyan-500/10 px-2 py-0.5 text-cyan-700 dark:text-cyan-300">
            Output
          </span>
          <span className="rounded-md bg-violet-500/10 px-2 py-0.5 text-violet-700 dark:text-violet-300">
            AI
          </span>
          <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-emerald-700 dark:text-emerald-300">
            Auto-Compile ON
          </span>
        </div>
      </div>

      {/* 3 Independent Live Panes */}
      <div className="grid divide-y divide-slate-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0 dark:divide-slate-800">
        {/* LaTeX Code Pane */}
        <div className="p-4 lg:col-span-4">
          <p className="mb-3 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <Code2 className="h-3.5 w-3.5 text-blue-500" />
            LaTeX Source
          </p>
          <pre className="overflow-x-auto rounded-lg bg-slate-50 p-3 font-mono text-[11.5px] leading-6 text-slate-700 dark:bg-slate-950 dark:text-slate-300">
            <code>
              <span className="text-violet-600 dark:text-violet-400">\title</span>
              &#123;<span className="text-emerald-600 dark:text-emerald-400">{title}</span>&#125;{"\n"}
              <span className="text-violet-600 dark:text-violet-400">\begin</span>&#123;document&#125;{"\n"}
              <span className="text-violet-600 dark:text-violet-400">\section</span>&#123;Energy-Momentum&#125;{"\n"}
              <span className="text-violet-600 dark:text-violet-400">\begin</span>&#123;equation&#125;{"\n"}
              {"  "}
              <span className={appliedAi ? "rounded bg-emerald-500/15 px-1 text-emerald-700 dark:text-emerald-300" : "text-cyan-700 dark:text-cyan-300"}>
                {equationLatex}
              </span>
              {"\n"}
              {"  "}<span className="text-slate-400">\label&#123;eq:disp&#125;</span>{"\n"}
              <span className="text-violet-600 dark:text-violet-400">\end</span>&#123;equation&#125;{"\n"}
              <span className="text-violet-600 dark:text-violet-400">\end</span>&#123;document&#125;
            </code>
          </pre>
        </div>

        {/* Interactive Editable Output Window */}
        <div className="bg-slate-100/75 p-4 lg:col-span-4 dark:bg-slate-950/60">
          <div className="mb-3 flex items-center justify-between">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <BookOpen className="h-3.5 w-3.5 text-cyan-500" />
              Editable Output
            </p>
            <span className="text-[10px] text-slate-400">Try editing title ↓</span>
          </div>
          <div className="rounded-lg border border-slate-300/80 bg-white p-5 font-serif text-slate-900 shadow-sm">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              aria-label="Try editing paper title"
              className="w-full rounded px-1 py-0.5 text-center text-base font-bold text-slate-900 transition hover:bg-indigo-50 focus:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-indigo-400/40"
            />
            <p className="mt-3 text-xs font-bold text-slate-800">
              1 &nbsp;Energy-Momentum
            </p>
            <div className="mt-3 flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-3 text-center text-sm italic transition">
              <span className="mx-auto font-serif tracking-wide">
                {appliedAi ? (
                  <>
                    E<sup>2</sup> = (pc)<sup>2</sup> + (mc<sup>2</sup>)<sup>2</sup>
                  </>
                ) : (
                  <>
                    E = mc<sup>2</sup>
                  </>
                )}
              </span>
              <span className="font-sans text-[10px] not-italic text-slate-500">
                (1)
              </span>
            </div>
            <p className="mt-2 text-center font-sans text-[10px] text-emerald-600">
              ● Live synced to main.tex
            </p>
          </div>
        </div>

        {/* Independent AI Assistant Window */}
        <div className="p-4 lg:col-span-4">
          <div className="mb-3 flex items-center justify-between">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <Sparkles className="h-3.5 w-3.5 text-violet-500" />
              AI Assistant Window
            </p>
            {appliedAi && (
              <button
                type="button"
                onClick={() => setAppliedAi(false)}
                className="inline-flex items-center gap-1 text-[10px] text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                Reset demo
              </button>
            )}
          </div>

          <div className="space-y-2.5 text-[11px]">
            <div className="ml-6 rounded-xl bg-gradient-to-r from-violet-600 via-blue-600 to-cyan-500 px-3 py-2 text-white shadow-xs">
              Generalize Eq. (1) to include relativistic momentum.
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-100 px-2.5 py-1.5 font-mono text-[10px] dark:border-slate-800">
                <span className="text-slate-600 dark:text-slate-300">
                  edit · main.tex
                </span>
                <span
                  className={
                    appliedAi
                      ? "font-sans font-semibold text-emerald-600 dark:text-emerald-400"
                      : "font-sans text-slate-400"
                  }
                >
                  {appliedAi ? "accepted" : "pending"}
                </span>
              </div>
              <div className="font-mono text-[10.5px]">
                <p className="bg-red-500/12 px-2.5 py-1 text-red-700 dark:text-red-300">
                  - E = mc^2
                </p>
                <p className="bg-emerald-500/12 px-2.5 py-1 text-emerald-700 dark:text-emerald-300">
                  + E^2 = (pc)^2 + (mc^2)^2
                </p>
              </div>
              {!appliedAi && (
                <div className="flex justify-end border-t border-slate-100 px-2.5 py-1.5 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setAppliedAi(true)}
                    className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[10px] font-semibold text-white transition hover:bg-emerald-500"
                  >
                    <Check className="h-3 w-3" />
                    Try Accept Diff
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
