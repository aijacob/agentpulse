import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { forwardRef } from "react";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// ---------------------------------------------------------------------------
// Button
// ---------------------------------------------------------------------------

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-signal text-[#0d0b1f] hover:bg-signal-strong",
        secondary: "border border-line-strong bg-raised text-fg hover:bg-hover",
        ghost: "text-fg-muted hover:bg-hover hover:text-fg",
        danger: "border border-bad/40 bg-bad-dim text-bad hover:bg-bad/20",
      },
      size: {
        sm: "h-7 px-2.5 text-[13px]",
        md: "h-8 px-3 text-[13px]",
        lg: "h-10 px-4 text-sm",
        icon: "size-8",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ className, variant, size, type = "button", ...props }, ref) {
  return <button ref={ref} type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
});

// ---------------------------------------------------------------------------
// Form controls
// ---------------------------------------------------------------------------

const control =
  "w-full rounded-md border border-line-strong bg-panel px-2.5 text-[13px] text-fg placeholder:text-fg-faint focus:border-signal focus:outline-none disabled:opacity-60";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn(control, "h-8", className)} {...props} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} className={cn(control, "min-h-20 py-2", className)} {...props} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, ...props }, ref) {
  return <select ref={ref} className={cn(control, "h-8 pr-7", className)} {...props} />;
});

export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[13px] font-medium text-fg">
        {label}
      </label>
      {children}
      {error ? <p className="text-xs text-bad">{error}</p> : hint ? <p className="text-xs text-fg-faint">{hint}</p> : null}
    </div>
  );
}

export function Checkbox({ label, description, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; description?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5">
      <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-signal)]" {...props} />
      <span>
        <span className="block text-[13px] text-fg">{label}</span>
        {description ? <span className="block text-xs text-fg-muted">{description}</span> : null}
      </span>
    </label>
  );
}

// ---------------------------------------------------------------------------
// Surfaces
// ---------------------------------------------------------------------------

export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("rounded-lg border border-line bg-panel", className)}>
      {title || actions ? (
        <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-2.5">
          <div className="min-w-0">
            {title ? <h2 className="text-[13px] font-medium text-fg">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-xs text-fg-muted">{description}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className={cn("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-lg font-semibold tracking-tight text-fg">{title}</h1>
        {description ? <p className="mt-0.5 max-w-2xl text-[13px] text-fg-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

const badgeVariants = cva("inline-flex items-center gap-1 rounded-sm px-1.5 py-px text-[11px] font-medium leading-4 whitespace-nowrap", {
  variants: {
    tone: {
      neutral: "bg-raised text-fg-muted border border-line",
      ok: "bg-ok-dim text-ok",
      bad: "bg-bad-dim text-bad",
      warn: "bg-warn-dim text-warn",
      signal: "bg-signal-dim text-signal-strong",
      info: "bg-[#14283c] text-info",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export function Badge({ tone, className, ...props }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { tone: "ok" | "bad" | "warn" | "neutral" | "info"; label: string }> = {
    success: { tone: "ok", label: "Success" },
    ok: { tone: "ok", label: "OK" },
    error: { tone: "bad", label: "Error" },
    running: { tone: "info", label: "Running" },
    open: { tone: "bad", label: "Open" },
    resolved: { tone: "ok", label: "Resolved" },
    ignored: { tone: "neutral", label: "Ignored" },
    firing: { tone: "bad", label: "Firing" },
    pending: { tone: "warn", label: "Pending" },
    failed: { tone: "bad", label: "Failed" },
    active: { tone: "ok", label: "Active" },
    archived: { tone: "neutral", label: "Archived" },
  };
  const entry = map[status] ?? { tone: "neutral" as const, label: status };
  return <Badge tone={entry.tone}>{entry.label}</Badge>;
}

export function CostSourceBadge({ estimated, provider }: { estimated: boolean; provider?: boolean }) {
  if (estimated) return <Badge tone="warn" title="Estimated from the model prices configured in Settings">Estimated</Badge>;
  if (provider) return <Badge tone="neutral" title="Reported by the provider or SDK">Reported</Badge>;
  return null;
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "bad" | "ok" }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <div className="truncate text-xs text-fg-muted">{label}</div>
      <div className={cn("tabular mt-1 truncate text-xl font-semibold tracking-tight", tone === "bad" ? "text-bad" : tone === "ok" ? "text-ok" : "text-fg")}>
        {value}
      </div>
      {sub ? <div className="tabular mt-0.5 truncate text-xs text-fg-faint">{sub}</div> : null}
    </div>
  );
}

/** A strip of stats separated by hairlines, instead of a grid of cards. */
export function StatStrip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("grid divide-line rounded-lg border border-line bg-panel max-sm:divide-y sm:divide-x", className)}>{children}</div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-line-strong px-5 py-8">
      <h3 className="text-sm font-medium text-fg">{title}</h3>
      {children ? <div className="max-w-xl text-[13px] text-fg-muted">{children}</div> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "bad" | "ok"; children: ReactNode }) {
  const styles = {
    info: "border-line-strong bg-raised text-fg-muted",
    warn: "border-warn/30 bg-warn-dim text-warn",
    bad: "border-bad/30 bg-bad-dim text-bad",
    ok: "border-ok/30 bg-ok-dim text-ok",
  }[tone];
  return <div className={cn("rounded-md border px-3 py-2 text-[13px]", styles)}>{children}</div>;
}

// Table primitives (plain elements with consistent styling).
export const tableClass = "w-full border-collapse text-[13px]";
export const thClass = "border-b border-line px-3 py-2 text-left text-xs font-medium text-fg-muted whitespace-nowrap";
export const tdClass = "border-b border-line/70 px-3 py-2 align-middle";
export const trHover = "hover:bg-raised/60";
