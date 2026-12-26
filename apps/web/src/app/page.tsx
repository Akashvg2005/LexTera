import {
  ArrowRight,
  BookOpen,
  FolderArchive,
  Lock,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
import {
  EntryTransition,
  ReplayIntroButton,
} from "@/components/entry-transition";
import { InteractiveWorkspacePreview } from "@/components/landing/interactive-preview";
import { ThemeToggle } from "@/components/theme-toggle";
import { WEB_ENV } from "@/lib/env";

async function checkApiStatus(): Promise<{
  reachable: boolean;
  label: string;
}> {
  try {
    const res = await fetch(`${WEB_ENV.apiUrl}/healthz`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return { reachable: false, label: `API HTTP ${res.status}` };
    const data = (await res.json()) as { version?: string };
    return { reachable: true, label: `API v${data.version ?? "0.1.0"} live` };
  } catch {
    return { reachable: false, label: "Cloud preview mode" };
  }
}

export default async function HomePage() {
  const apiStatus = await checkApiStatus();

  return (
    <EntryTransition>
      <div className="relative min-h-screen overflow-x-clip bg-[#fafbfe] text-slate-900 dark:bg-[#070a12] dark:text-slate-100">
        {/* Subtle full-page architectural grid */}
        <div
          aria-hidden="true"
          className="bg-lextera-grid-light dark:bg-lextera-grid-dark pointer-events-none fixed inset-0 -z-20 opacity-80"
        />
        {/* Ambient radial light blooms */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed -top-32 right-[-120px] -z-10 h-[520px] w-[520px] rounded-full bg-cyan-400/18 blur-3xl dark:bg-cyan-500/18"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none fixed top-20 left-[-140px] -z-10 h-[480px] w-[480px] rounded-full bg-violet-500/15 blur-3xl dark:bg-violet-600/20"
        />

        {/* Sticky Glass Navigation */}
        <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/75 backdrop-blur-xl dark:border-white/10 dark:bg-[#070a12]/75">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
            <Link href="/" aria-label="LexTera home">
              <BrandLogo variant="compact" />
            </Link>

            <nav className="flex items-center gap-1.5 sm:gap-3">
              <a
                href="#demo"
                className="hidden rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 transition hover:text-slate-950 md:inline-block dark:text-slate-300 dark:hover:text-white"
              >
                Live Demo
              </a>
              <a
                href="#features"
                className="hidden rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 transition hover:text-slate-950 md:inline-block dark:text-slate-300 dark:hover:text-white"
              >
                Features
              </a>
              <a
                href="#security"
                className="hidden rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 transition hover:text-slate-950 md:inline-block dark:text-slate-300 dark:hover:text-white"
              >
                Security
              </a>
              <ThemeToggle />
              <Link
                href="/login"
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Sign in
              </Link>
              <Link
                href="/signup"
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-violet-600 via-blue-600 to-cyan-500 px-4 py-1.5 text-sm font-semibold text-white shadow-sm shadow-indigo-500/25 transition hover:opacity-95"
              >
                Start free
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </nav>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-6">
          {/* Editorial Split Hero */}
          <section className="grid items-center gap-12 pt-14 pb-16 lg:grid-cols-12 lg:pt-20 lg:pb-24">
            <div className="space-y-6 lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/25 bg-white/90 px-3.5 py-1 text-xs font-medium text-slate-700 shadow-xs dark:border-cyan-400/25 dark:bg-slate-900/80 dark:text-slate-300">
                <span
                  className={`h-2 w-2 rounded-full ${
                    apiStatus.reachable ? "bg-emerald-500" : "bg-cyan-400"
                  }`}
                />
                {apiStatus.label} · Prism-Inspired LaTeX IDE
              </div>

              <h1 className="text-4xl font-bold tracking-tight text-slate-950 sm:text-5xl lg:text-[3.6rem] lg:leading-[1.08] dark:text-white">
                Write science.{" "}
                <span className="block bg-gradient-to-r from-violet-600 via-blue-500 to-cyan-400 bg-clip-text text-transparent">
                  Not syntax.
                </span>
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg dark:text-slate-400">
                LexTera pairs a Monaco LaTeX editor with an instant editable
                paper, fast Tectonic PDF auto-compile, and an independent AI
                assistant that proposes reviewable diffs — never silent edits.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href="/signup"
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 via-blue-600 to-cyan-500 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:translate-y-[-1px] hover:opacity-95"
                >
                  Launch workspace
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/dashboard"
                  className="rounded-xl border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-800 shadow-xs transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Open dashboard
                </Link>
              </div>

              <div className="flex flex-wrap gap-x-5 gap-y-2 pt-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>✓ Instant KaTeX preview</span>
                <span>✓ Isolated Tectonic PDF</span>
                <span>✓ Diff-reviewed AI edits</span>
                <span>✓ Zero lock-in ZIP</span>
              </div>
            </div>

            {/* Orbital Brand Centerpiece */}
            <div className="flex items-center justify-center lg:col-span-5">
              <div className="relative flex h-72 w-72 items-center justify-center sm:h-80 sm:w-80">
                <div
                  aria-hidden="true"
                  className="absolute inset-6 rounded-full bg-gradient-to-tr from-violet-500/25 via-blue-500/20 to-cyan-400/25 blur-2xl"
                />
                <span
                  aria-hidden="true"
                  className="animate-lextera-orbit absolute inset-4 rounded-full border border-dashed border-indigo-400/35 dark:border-cyan-400/30"
                />
                <span
                  aria-hidden="true"
                  className="animate-lextera-orbit-rev absolute inset-0 rounded-full border border-transparent border-t-violet-500/50 border-r-cyan-400/40"
                />

                <BrandLogo variant="hero" />

                {/* Floating live status badges */}
                <div className="absolute -top-1 left-2 rounded-lg border border-slate-200/90 bg-white/95 px-2.5 py-1 font-mono text-[10px] font-medium text-indigo-600 shadow-md dark:border-white/10 dark:bg-slate-900/90 dark:text-cyan-300">
                  \begin&#123;equation&#125;
                </div>
                <div className="absolute right-0 bottom-5 rounded-lg border border-emerald-500/30 bg-white/95 px-2.5 py-1 text-[10px] font-semibold text-emerald-600 shadow-md dark:bg-slate-900/90 dark:text-emerald-400">
                  ● Auto-Compiled
                </div>
                <div className="absolute bottom-14 -left-3 rounded-lg border border-violet-500/30 bg-white/95 px-2.5 py-1 text-[10px] font-semibold text-violet-600 shadow-md dark:bg-slate-900/90 dark:text-violet-300">
                  AI Diff Ready
                </div>
              </div>
            </div>
          </section>

          {/* Interactive 3-Pane Live Demo */}
          <section id="demo" className="pb-24">
            <div className="mb-8 flex flex-col items-center text-center">
              <span className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-600 dark:text-cyan-400">
                Interactive Preview
              </span>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl dark:text-white">
                Code, editable paper, and AI — side by side
              </h2>
              <p className="mt-2 max-w-xl text-sm text-slate-600 dark:text-slate-400">
                Edit the paper title or click <strong>Try Accept Diff</strong>{" "}
                below to watch bidirectional sync update LaTeX in real time.
              </p>
            </div>
            <InteractiveWorkspacePreview />
          </section>

          {/* Asymmetric Bento Grid */}
          <section id="features" className="pb-24">
            <div className="grid gap-5 md:grid-cols-12">
              <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-xs md:col-span-7 dark:border-slate-800 dark:bg-slate-900/70">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-cyan-300">
                  <BookOpen className="h-5 w-5" />
                </span>
                <h3 className="mt-4 text-lg font-semibold text-slate-950 dark:text-white">
                  Bidirectional Visual Document ↔ LaTeX
                </h3>
                <p className="mt-2 max-w-lg text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Click titles, headings, paragraphs, lists, table cells, or
                  equations to edit directly inside the rendered paper. Source-mapped
                  patching updates only that exact span in your `.tex` file —
                  preserving preamble, labels, comments, and macros.
                </p>
              </div>

              <div className="rounded-2xl border border-violet-500/25 bg-gradient-to-br from-violet-500/8 via-indigo-500/5 to-cyan-400/10 p-7 md:col-span-5 dark:border-violet-500/30">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-600 dark:text-violet-300">
                  <Sparkles className="h-5 w-5" />
                </span>
                <h3 className="mt-4 text-lg font-semibold text-slate-950 dark:text-white">
                  Independent AI Window
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Keep AI chat open next to both LaTeX code and output. Every
                  change comes back as a version-checked diff showing which files
                  were read.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-xs md:col-span-5 dark:border-slate-800 dark:bg-slate-900/70">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <Zap className="h-5 w-5" />
                </span>
                <h3 className="mt-4 text-lg font-semibold text-slate-950 dark:text-white">
                  Auto-Compile + Warm Tectonic Cache
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Single-pass draft auto-compile runs cleanly in the background
                  while you write, with full multi-pass PDF rendering and
                  clickable line-linked logs on demand.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-xs md:col-span-7 dark:border-slate-800 dark:bg-slate-900/70">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/10 text-cyan-700 dark:text-cyan-300">
                  <FolderArchive className="h-5 w-5" />
                </span>
                <h3 className="mt-4 text-lg font-semibold text-slate-950 dark:text-white">
                  Multi-File Projects, Conflict Safety &amp; Zero Lock-In
                </h3>
                <p className="mt-2 max-w-lg text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Full folder trees, project-wide search &amp; replace, live
                  section/label outline, optimistic-locked autosave with conflict
                  resolution, and hardened ZIP import/export so your papers are
                  always standard LaTeX.
                </p>
              </div>
            </div>
          </section>

          {/* 3-Step Workflow Strip */}
          <section className="pb-24">
            <div className="grid gap-6 border-y border-slate-200/80 py-12 md:grid-cols-3 dark:border-slate-800/80">
              {[
                {
                  step: "01",
                  title: "Start or import",
                  desc: "Create from a clean main.tex template or import any existing LaTeX ZIP project safely.",
                },
                {
                  step: "02",
                  title: "Write visually or with AI",
                  desc: "Edit in Monaco, directly inside the KaTeX paper, or review diff proposals from the AI window.",
                },
                {
                  step: "03",
                  title: "Auto-compile & export",
                  desc: "Watch draft PDFs update automatically, jump straight to error lines, and export anytime.",
                },
              ].map((item) => (
                <div key={item.step} className="space-y-2">
                  <span className="font-mono text-xs font-bold text-indigo-600 dark:text-cyan-400">
                    {item.step}
                  </span>
                  <h3 className="text-base font-semibold text-slate-950 dark:text-white">
                    {item.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* Security Band */}
          <section id="security" className="pb-24">
            <div className="grid gap-4 sm:grid-cols-3">
              {[
                {
                  icon: ShieldCheck,
                  title: "Isolated Tectonic Workers",
                  desc: "Non-root execution, timeouts, memory limits, and pinned offline bundles.",
                },
                {
                  icon: Lock,
                  title: "Server-Side AI Keys",
                  desc: "Provider keys never hit the browser. Scoped read-only tools enforce project isolation.",
                },
                {
                  icon: Sparkles,
                  title: "No Silent Overwrites",
                  desc: "Every save and AI proposal checks expected file versions before touching your work.",
                },
              ].map(({ icon: Icon, title, desc }) => (
                <div
                  key={title}
                  className="flex items-start gap-3 rounded-xl border border-slate-200/80 bg-white/70 p-5 dark:border-slate-800 dark:bg-slate-900/40"
                >
                  <Icon className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600 dark:text-cyan-400" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {title}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Final Dark Luminous CTA */}
          <section className="pb-24">
            <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#070a12] px-8 py-14 text-center text-white shadow-2xl">
              <div
                aria-hidden="true"
                className="bg-lextera-grid-dark pointer-events-none absolute inset-0 opacity-60"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 -top-24 mx-auto h-64 max-w-2xl rounded-full bg-gradient-to-r from-violet-600/35 via-blue-500/30 to-cyan-400/35 blur-3xl"
              />
              <div className="relative z-10 mx-auto max-w-2xl space-y-5">
                <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
                  Focus on your research. Let LexTera handle the LaTeX.
                </h2>
                <p className="text-sm text-slate-300 sm:text-base">
                  Launch your workspace in seconds with bidirectional editing,
                  auto-compile, and AI diffs.
                </p>
                <div className="pt-2">
                  <Link
                    href="/signup"
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 via-blue-500 to-cyan-400 px-7 py-3 text-sm font-semibold text-slate-950 shadow-lg transition hover:opacity-95"
                  >
                    Create your free workspace
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>
          </section>
        </main>

        <footer className="border-t border-slate-200/80 py-8 dark:border-slate-800/80">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 text-xs text-slate-500">
            <BrandLogo variant="compact" />
            <div className="flex items-center gap-4">
              <ReplayIntroButton />
              <a
                href="https://github.com/Akashvg2005/LexTera"
                target="_blank"
                rel="noreferrer"
                className="hover:text-slate-900 dark:hover:text-white"
              >
                GitHub
              </a>
            </div>
          </div>
        </footer>
      </div>
    </EntryTransition>
  );
}
