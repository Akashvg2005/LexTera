"use client";

import { Check, RotateCcw } from "lucide-react";
import { useState } from "react";

export function InteractiveWorkspacePreview() {
  const [title, setTitle] = useState("Relativistic Dispersion Relation");
  const [appliedAi, setAppliedAi] = useState(false);

  const equationLatex = appliedAi
    ? "E^2 = (pc)^2 + (mc^2)^2"
    : "E = mc^2";

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-[#23262f] dark:bg-[#111318]">
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs dark:border-[#23262f] dark:bg-[#0d0f14]">
        <div className="flex items-center gap-3">
          <span className="font-mono text-[11px] font-medium text-slate-600 dark:text-slate-300">
            main.tex
          </span>
          <span className="text-[11px] text-slate-400">Saved</span>
        </div>
        <div className="hidden items-center gap-2 text-[11px] text-slate-500 sm:flex dark:text-slate-400">
          <span className="rounded border border-slate-200 bg-white px-2 py-0.5 dark:border-[#23262f] dark:bg-[#161920]">
            Code
          </span>
          <span className="rounded border border-slate-200 bg-white px-2 py-0.5 dark:border-[#23262f] dark:bg-[#161920]">
            Document
          </span>
          <span className="rounded border border-slate-200 bg-white px-2 py-0.5 dark:border-[#23262f] dark:bg-[#161920]">
            Assistant
          </span>
        </div>
      </div>

      <div className="grid divide-y divide-slate-200 lg:grid-cols-12 lg:divide-x lg:divide-y-0 dark:divide-[#23262f]">
        {/* Source */}
        <div className="p-5 lg:col-span-4">
          <p className="mb-3 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            LaTeX source
          </p>
          <pre className="overflow-x-auto font-mono text-[11.5px] leading-6 text-slate-700 dark:text-slate-300">
            <code>
              <span className="text-[#2546d8] dark:text-[#7c98ff]">\title</span>
              &#123;<span className="text-slate-900 dark:text-white">{title}</span>&#125;{"\n"}
              <span className="text-[#2546d8] dark:text-[#7c98ff]">\begin</span>&#123;document&#125;{"\n"}
              <span className="text-[#2546d8] dark:text-[#7c98ff]">\section</span>&#123;Energy and Momentum&#125;{"\n"}
              <span className="text-[#2546d8] dark:text-[#7c98ff]">\begin</span>&#123;equation&#125;{"\n"}
              {"  "}
              <span
                className={
                  appliedAi
                    ? "rounded bg-emerald-500/12 px-1 text-emerald-700 dark:text-emerald-300"
                    : "text-slate-900 dark:text-slate-100"
                }
              >
                {equationLatex}
              </span>
              {"\n"}
              {"  "}
              <span className="text-slate-400">\label&#123;eq:disp&#125;</span>
              {"\n"}
              <span className="text-[#2546d8] dark:text-[#7c98ff]">\end</span>&#123;equation&#125;{"\n"}
              <span className="text-[#2546d8] dark:text-[#7c98ff]">\end</span>&#123;document&#125;
            </code>
          </pre>
        </div>

        {/* Editable document */}
        <div className="bg-slate-50/70 p-5 lg:col-span-4 dark:bg-[#0d0f14]">
          <div className="mb-3 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Editable document</span>
            <span>Click title to edit</span>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-5 font-serif text-slate-900 shadow-xs">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              aria-label="Edit document title"
              className="w-full rounded px-1 py-0.5 text-center text-[15px] font-bold text-slate-900 transition hover:bg-slate-100 focus:bg-slate-100 focus:outline-none"
            />
            <p className="mt-4 text-xs font-bold text-slate-800">
              1 &nbsp;Energy and Momentum
            </p>
            <div className="mt-3 flex items-center justify-between border-y border-slate-100 py-3 text-sm italic">
              <span className="mx-auto">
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
              <span className="font-sans text-[10px] not-italic text-slate-400">
                (1)
              </span>
            </div>
          </div>
        </div>

        {/* Assistant */}
        <div className="p-5 lg:col-span-4">
          <div className="mb-3 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>Assistant</span>
            {appliedAi && (
              <button
                type="button"
                onClick={() => setAppliedAi(false)}
                className="inline-flex items-center gap-1 text-[11px] hover:text-slate-900 dark:hover:text-white"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            )}
          </div>
          <div className="space-y-3 text-xs">
            <p className="rounded-lg bg-slate-100 px-3 py-2 text-slate-800 dark:bg-[#191c24] dark:text-slate-200">
              Include the momentum term in Eq. (1).
            </p>
            <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-[#23262f]">
              <div className="flex items-center justify-between border-b border-slate-100 px-3 py-1.5 font-mono text-[10px] text-slate-500 dark:border-[#23262f]">
                <span>main.tex</span>
                <span className={appliedAi ? "text-emerald-600 dark:text-emerald-400" : ""}>
                  {appliedAi ? "Applied" : "Proposed change"}
                </span>
              </div>
              <div className="font-mono text-[11px]">
                <p className="bg-red-50 px-3 py-1.5 text-red-700 dark:bg-red-500/10 dark:text-red-300">
                  - E = mc^2
                </p>
                <p className="bg-emerald-50 px-3 py-1.5 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
                  + E^2 = (pc)^2 + (mc^2)^2
                </p>
              </div>
              {!appliedAi && (
                <div className="flex justify-end border-t border-slate-100 px-3 py-2 dark:border-[#23262f]">
                  <button
                    type="button"
                    onClick={() => setAppliedAi(true)}
                    className="inline-flex items-center gap-1 rounded-md bg-[#2546d8] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[#1d39b8]"
                  >
                    <Check className="h-3 w-3" />
                    Accept change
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
