import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
import {
  EntryTransition,
  ReplayIntroButton,
} from "@/components/entry-transition";
import { InteractiveWorkspacePreview } from "@/components/landing/interactive-preview";
import { ThemeToggle } from "@/components/theme-toggle";

export default function HomePage() {
  return (
    <EntryTransition>
      <div className="min-h-screen bg-[#fcfcfd] text-[#0f1115] dark:bg-[#0b0c0f] dark:text-[#f3f4f6]">
        {/* Header */}
        <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-[#fcfcfd]/90 backdrop-blur-md dark:border-[#1e2129] dark:bg-[#0b0c0f]/90">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
            <Link href="/" aria-label="LexTera home">
              <BrandLogo variant="compact" />
            </Link>

            <nav className="flex items-center gap-2 sm:gap-4">
              <a
                href="#preview"
                className="hidden text-sm text-slate-600 transition hover:text-slate-950 sm:inline-block dark:text-slate-400 dark:hover:text-white"
              >
                Preview
              </a>
              <a
                href="#features"
                className="hidden text-sm text-slate-600 transition hover:text-slate-950 sm:inline-block dark:text-slate-400 dark:hover:text-white"
              >
                Features
              </a>
              <ThemeToggle />
              <Link
                href="/login"
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5"
              >
                Sign in
              </Link>
              <Link
                href="/signup"
                className="rounded-lg bg-[#0f1115] px-3.5 py-1.5 text-sm font-medium text-white transition hover:bg-slate-800 dark:bg-white dark:text-[#0b0c0f] dark:hover:bg-slate-200"
              >
                Get started
              </Link>
            </nav>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-6">
          {/* Editorial Hero */}
          <section className="py-16 sm:py-24">
            <div className="max-w-3xl">
              <h1 className="text-4xl font-semibold tracking-[-0.03em] text-slate-950 sm:text-5xl lg:text-6xl dark:text-white">
                Write papers in LaTeX, without fighting the syntax.
              </h1>
              <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg dark:text-slate-400">
                LexTera combines a fast LaTeX editor, an editable rendered
                document, automatic PDF compilation, and a project-aware
                assistant that proposes changes for your review before touching
                a line.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href="/signup"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#2546d8] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#1d39b8]"
                >
                  Create an account
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/login"
                  className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-800 transition hover:bg-slate-50 dark:border-[#2a2e39] dark:bg-[#111318] dark:text-slate-200 dark:hover:bg-[#171a22]"
                >
                  Sign in
                </Link>
              </div>
            </div>
          </section>

          {/* Interactive Workspace Preview */}
          <section id="preview" className="pb-20 sm:pb-24">
            <InteractiveWorkspacePreview />
          </section>

          {/* Clean Feature Grid */}
          <section id="features" className="border-t border-slate-200 py-16 sm:py-20 dark:border-[#1e2129]">
            <div className="grid gap-10 sm:grid-cols-2">
              <div className="space-y-2">
                <h2 className="text-base font-semibold text-slate-950 dark:text-white">
                  Edit directly in the document
                </h2>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Update titles, headings, paragraphs, lists, table cells, and
                  equations inside the live rendered paper. Every edit stays
                  synchronized with your underlying LaTeX source.
                </p>
              </div>

              <div className="space-y-2">
                <h2 className="text-base font-semibold text-slate-950 dark:text-white">
                  Reviewable AI assistance
                </h2>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Keep the assistant open in its own window alongside your code
                  and output. Generate tables, equations, and fixes as clear
                  diffs — accept or reject each change individually.
                </p>
              </div>

              <div className="space-y-2">
                <h2 className="text-base font-semibold text-slate-950 dark:text-white">
                  Automatic compilation and clear logs
                </h2>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Draft PDFs update automatically as you write. Click any error
                  or warning in the log panel to jump straight to the exact
                  file and line in your editor.
                </p>
              </div>

              <div className="space-y-2">
                <h2 className="text-base font-semibold text-slate-950 dark:text-white">
                  Standard LaTeX projects, no lock-in
                </h2>
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Organize multi-file papers with folders, outline navigation,
                  project-wide search, and conflict-safe autosave. Import or
                  export your project as a ZIP archive anytime.
                </p>
              </div>
            </div>
          </section>

          {/* Simple Workflow */}
          <section className="border-t border-slate-200 py-16 sm:py-20 dark:border-[#1e2129]">
            <div className="grid gap-8 md:grid-cols-3">
              <div>
                <p className="font-mono text-xs text-slate-400">01</p>
                <h3 className="mt-2 text-sm font-semibold text-slate-950 dark:text-white">
                  Create or import
                </h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                  Start from a clean document or upload an existing LaTeX ZIP
                  project.
                </p>
              </div>
              <div>
                <p className="font-mono text-xs text-slate-400">02</p>
                <h3 className="mt-2 text-sm font-semibold text-slate-950 dark:text-white">
                  Write and refine
                </h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                  Move seamlessly between LaTeX source, visual editing, and the
                  assistant window.
                </p>
              </div>
              <div>
                <p className="font-mono text-xs text-slate-400">03</p>
                <h3 className="mt-2 text-sm font-semibold text-slate-950 dark:text-white">
                  Compile and export
                </h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                  Download your compiled PDF or export the complete LaTeX source
                  archive.
                </p>
              </div>
            </div>
          </section>

          {/* Restrained Bottom CTA */}
          <section className="border-t border-slate-200 py-16 sm:py-20 dark:border-[#1e2129]">
            <div className="flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
                  Ready to start writing?
                </h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Sign in with Google or email to create your first project.
                </p>
              </div>
              <Link
                href="/signup"
                className="inline-flex items-center gap-2 rounded-lg bg-[#2546d8] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[#1d39b8]"
              >
                Get started
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </section>
        </main>

        <footer className="border-t border-slate-200 py-8 dark:border-[#1e2129]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 text-xs text-slate-500">
            <BrandLogo variant="compact" />
            <div className="flex items-center gap-5">
              <ReplayIntroButton />
              <a
                href="https://github.com/Akashvg2005/LexTera"
                target="_blank"
                rel="noreferrer"
                className="hover:text-slate-900 dark:hover:text-slate-100"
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
