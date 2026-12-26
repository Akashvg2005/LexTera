"use client";

interface BrandLogoProps {
  /** "icon" = compact monogram + wordmark for headers; "hero" = full lockup for landing page */
  variant?: "compact" | "hero";
  className?: string;
}

/**
 * Automatically swaps between the light-mode and dark-mode LexTera logos
 * matching the active Tailwind `.dark` theme class.
 */
export function BrandLogo({ variant = "compact", className = "" }: BrandLogoProps) {
  if (variant === "hero") {
    return (
      <div className={`relative mx-auto overflow-hidden rounded-2xl ${className}`}>
        {/* Light mode full lockup */}
        <img
          src="/brand/logo-light.jpg"
          alt="LexTera — AI-Native LaTeX Workspace"
          className="block h-auto w-full object-cover object-center dark:hidden"
        />
        {/* Dark mode full lockup */}
        <img
          src="/brand/logo-dark.jpg"
          alt="LexTera — AI-Native LaTeX Workspace"
          className="hidden h-auto w-full object-cover object-center dark:block"
        />
      </div>
    );
  }

  // Compact header lockup: cropped cleanly to the LT emblem + crisp wordmark
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <span className="relative h-8 w-8 shrink-0 overflow-hidden rounded-lg border border-slate-200/80 bg-[#f6f8fb] dark:border-slate-700/80 dark:bg-[#0d111a]">
        <img
          src="/brand/logo-light.jpg"
          alt="LexTera logo"
          className="block h-full w-full scale-[2.2] object-cover object-[50%_33%] dark:hidden"
        />
        <img
          src="/brand/logo-dark.jpg"
          alt="LexTera logo"
          className="hidden h-full w-full scale-[2.2] object-cover object-[50%_33%] dark:block"
        />
      </span>
      <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
        Lex
        <span className="bg-gradient-to-r from-indigo-500 via-blue-500 to-cyan-400 bg-clip-text text-transparent">
          Tera
        </span>
      </span>
    </span>
  );
}
