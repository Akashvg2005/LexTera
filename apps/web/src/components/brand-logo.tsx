"use client";

interface BrandLogoProps {
  /** "compact" = header badge + wordmark; "hero" = floating glowing emblem */
  variant?: "compact" | "hero";
  className?: string;
}

/**
 * Renders the LexTera Σ-orbit brand mark (transparent RGBA PNG) inside a crisp
 * dark luminous frame so it pops cleanly in both light and dark modes.
 */
export function BrandLogo({
  variant = "compact",
  className = "",
}: BrandLogoProps) {
  if (variant === "hero") {
    return (
      <div
        className={`relative mx-auto flex h-32 w-32 items-center justify-center sm:h-36 sm:w-36 ${className}`}
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-[2rem] bg-gradient-to-tr from-violet-600/45 via-blue-500/40 to-cyan-400/45 blur-2xl"
        />
        <div className="animate-lextera-float relative h-full w-full overflow-hidden rounded-[1.8rem] border border-white/15 bg-[#090d18] p-2 shadow-2xl shadow-indigo-500/30">
          <img
            src="/brand/logo-mark.png"
            alt="LexTera logo mark"
            className="h-full w-full scale-[1.22] object-contain"
          />
        </div>
      </div>
    );
  }

  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <span className="relative h-8 w-8 shrink-0 overflow-hidden rounded-lg border border-indigo-400/25 bg-[#090d18] shadow-sm shadow-indigo-500/20">
        <img
          src="/brand/logo-mark.png"
          alt="LexTera logo"
          className="h-full w-full scale-[1.28] object-contain"
        />
      </span>
      <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
        Lex
        <span className="bg-gradient-to-r from-violet-500 via-blue-500 to-cyan-400 bg-clip-text text-transparent">
          Tera
        </span>
      </span>
    </span>
  );
}
