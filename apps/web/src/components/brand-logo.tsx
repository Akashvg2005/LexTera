"use client";

interface BrandLogoProps {
  variant?: "compact" | "hero";
  className?: string;
}

export function BrandLogo({
  variant = "compact",
  className = "",
}: BrandLogoProps) {
  if (variant === "hero") {
    return (
      <div
        className={`relative h-28 w-28 overflow-hidden rounded-3xl border border-slate-200/80 bg-[#0b0c0f] p-2 shadow-sm dark:border-white/10 ${className}`}
      >
        <img
          src="/brand/logo-mark.png"
          alt="LexTera"
          className="h-full w-full scale-[1.2] object-contain"
        />
      </div>
    );
  }

  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <span className="relative h-7 w-7 shrink-0 overflow-hidden rounded-md border border-slate-200/80 bg-[#0b0c0f] dark:border-white/10">
        <img
          src="/brand/logo-mark.png"
          alt="LexTera"
          className="h-full w-full scale-[1.25] object-contain"
        />
      </span>
      <span className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">
        LexTera
      </span>
    </span>
  );
}
