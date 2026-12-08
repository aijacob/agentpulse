import { cn } from "./ui";

/** The AgentPulse mark: a signal trace whose peaks are nodes. */
export function LogoMark({ className, title = "AgentPulse" }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-6", className)} role="img" aria-label={title}>
      <rect width="32" height="32" rx="7" fill="#8b7bff" />
      <path d="M4.5 17.5h5l3-8.5 4.5 15 3-10.5 2 4h5.5" fill="none" stroke="#0d0b1f" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12.5" cy="9" r="2" fill="#0d0b1f" />
      <circle cx="20" cy="13.5" r="2" fill="#0d0b1f" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold tracking-tight text-fg", className)}>
      <LogoMark />
      <span>AgentPulse</span>
    </span>
  );
}
