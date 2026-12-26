import {
  ArrowRight,
  BookOpen,
  Code2,
  FolderArchive,
  Sparkles,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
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
    if (!res.ok) {
      return { reachable: false, label: `API HTTP ${res.status}` };
    }
    const data = (await res.json()) as { version?: string };
    return {
      reachable: true,
      label: `Live API v${data.version ?? "0.1.0"}`,
    };
  } catch {
    return {
      reachable: false,
      label: "API offline",
    };
  }
}

export default async function HomePage() {
  const apiStatus = await checkApiStatus();

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#f6f8fb] text-slate-900 dark:bg-[#0d111a] dark:text-slate-100">
      {/* Ambient gradient glow matching the LT brand mark */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 -top-40 -z-10 mx-auto h-[520px] max-w-5xl rounded-full bg-gradient-to-tr from-blue-500/20 via-purple-500/15 to-cyan-400/20 blur-3xl dark:from-blue-600/25 dark:via-purple-600/20 dark:to-cyan-500/20"
      />

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/75 backdrop-blur-md dark:border-slate-800/70 dark:bg-[#0d111a]/75">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
          <Link href="/" aria-label="LexTera home">
            <BrandLogo variant="compact" />
          </Link>

          <nav className="flex items-center gap-2 sm:gap-3">
            <a
              href="#features"
              className="hidden rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 transition hover:text-slate-900 sm:inline-block dark:text-slate-300 dark:hover:text-white"
            >
              Features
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
              className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-blue-600 via-indigo-600 to-cyan-500 px-4 py-1.5 text-sm font-medium text-white shadow-sm transition hover:opacity-95"
            >
              Get started
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6">
        {/* Hero */}
        <section className="flex flex-col items-center pt-14 pb-16 text-center sm:pt-20">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-indigo-500/25 bg-white/80 px-3.5 py-1 text-xs font-medium text-slate-700 shadow-xs dark:border-indigo-400/25 dark:bg-slate-900/70 dark:text-slate-300">
            <span
              className={`h-2 w-2 rounded-full ${
                apiStatus.reachable ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />
            {apiStatus.label} · AI-Native LaTeX Workspace
          </div>

          <BrandLogo
            variant="hero"
            className="mb-8 w-full max-w-[340px] border border-slate-200/80 shadow-lg shadow-indigo-500/10 sm:max-w-[400px] dark:border-slate-800/80 dark:shadow-cyan-500/10"
          />

          <h1 className="max-w-3xl text-4xl font-bold tracking-tight text-slate-950 sm:text-5xl lg:text-6xl dark:text-white">
            Edit LaTeX visually.{" "}
            <span className="bg-gradient-to-r from-blue-600 via-violet-500 to-cyan-400 bg-clip-text text-transparent">
              Co-author with AI.
            </span>
          </h1>

          <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg dark:text-slate-400">
            A Prism-inspired scientific workspace combining Monaco LaTeX code,
            an instant editable paper with live KaTeX math, fast Tectonic PDF
            auto-compile, and an independent AI assistant that proposes
            reviewable diffs.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/signup"
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-cyan-500 px-6 py-3 text-sm font-semibold text-white shadow-md shadow-indigo-500/25 transition hover:opacity-95"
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
        </section>

        {/* Independent 4-Window Workspace Mockup */}
        <section className="pb-20">
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-indigo-500/10 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/70">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                <span className="ml-3 font-mono text-[11px] text-slate-500">
                  quantum-paper / main.tex
                </span>
              </div>
              <div className="hidden items-center gap-1.5 sm:flex">
                <span className="rounded bg-indigo-500/15 px-2 py-0.5 text-[10px] font-medium text-indigo-600 dark:text-indigo-300">
                  Code
                </span>
                <span className="rounded bg-cyan-500/15 px-2 py-0.5 text-[10px] font-medium text-cyan-700 dark:text-cyan-300">
                  Output
                </span>
                <span className="rounded bg-purple-500/15 px-2 py-0.5 text-[10px] font-medium text-purple-700 dark:text-purple-300">
                  AI
                </span>
                <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                  Auto ✓
                </span>
              </div>
            </div>

            <div className="grid divide-y divide-slate-200 md:grid-cols-3 md:divide-x md:divide-y-0 dark:divide-slate-800">
              {/* Code pane preview */}
              <div className="p-4 font-mono text-[11px] leading-6 text-slate-700 dark:text-slate-300">
                <p className="mb-2 flex items-center gap-1.5 font-sans text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <Code2 className="h-3.5 w-3.5 text-blue-500" />
                  LaTeX Code
                </p>
                <p><span className="text-indigo-500">\section</span>&#123;Energy&#125;</p>
                <p>According to relativity:</p>
                <p><span className="text-indigo-500">\begin&#123;equation&#125;</span></p>
                <p className="pl-3 text-teal-600 dark:text-teal-400">E = mc^2 \label&#123;eq:e&#125;</p>
                <p><span className="text-indigo-500">\end&#123;equation&#125;</span></p>
              </div>

              {/* Editable Document output preview */}
              <div className="bg-slate-50/70 p-4 dark:bg-slate-950/40">
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <BookOpen className="h-3.5 w-3.5 text-cyan-500" />
                  Live Output Window
                </p>
                <div className="rounded-lg border border-slate-200 bg-white p-4 font-serif text-slate-900 shadow-xs">
                  <p className="text-sm font-bold">1 &nbsp;Energy</p>
                  <p className="mt-1 text-xs text-slate-700">
                    According to relativity:
                  </p>
                  <div className="mt-3 flex items-center justify-between rounded bg-indigo-50/60 px-3 py-2 text-sm italic">
                    <span className="mx-auto">E = mc²</span>
                    <span className="text-[10px] not-italic text-slate-500">(1)</span>
                  </div>
                </div>
              </div>

              {/* Independent AI Assistant preview */}
              <div className="p-4">
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <Sparkles className="h-3.5 w-3.5 text-purple-500" />
                  AI Assistant Window
                </p>
                <div className="space-y-2 text-[11px]">
                  <div className="rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 px-3 py-2 text-white">
                    Add a momentum term to Eq. (1).
                  </div>
                  <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
                    <div className="bg-red-500/15 px-2.5 py-1 font-mono text-[10px] text-red-700 dark:text-red-300">
                      - E = mc^2
                    </div>
                    <div className="bg-emerald-500/15 px-2.5 py-1 font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                      + E^2 = (pc)^2 + (mc^2)^2
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="pb-24">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: BookOpen,
                title: "Bidirectional Editing",
                desc: "Edit headings, equations, lists, and tables directly in the visual paper and watch your LaTeX source update live.",
              },
              {
                icon: Sparkles,
                title: "Independent AI Window",
                desc: "Keep AI chat open side-by-side with both LaTeX and output. Review diffs before applying with version checks.",
              },
              {
                icon: Zap,
                title: "Auto-Compile + Tectonic",
                desc: "Instant KaTeX preview while you type, warm-cache draft PDF auto-compile, and full multi-pass PDF export.",
              },
              {
                icon: FolderArchive,
                title: "Standard LaTeX, Zero Lock-In",
                desc: "Multi-file projects, conflict-safe autosave, live outline, search & replace, and hardened ZIP import/export.",
              },
            ].map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="rounded-2xl border border-slate-200 bg-white/90 p-6 transition hover:border-indigo-400/60 dark:border-slate-800 dark:bg-slate-900/70"
              >
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500/15 via-purple-500/15 to-cyan-400/15 text-indigo-600 dark:text-cyan-300">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">
                  {title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  {desc}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200/80 py-8 dark:border-slate-800/80">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 text-xs text-slate-500">
          <BrandLogo variant="compact" />
          <p>Built for students, researchers, and scientific writers.</p>
        </div>
      </footer>
    </div>
  );
}
