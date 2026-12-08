import type { ReactNode } from "react";
import { cn } from "./ui";

/** Horizontal bars for ranked distributions (models, error categories, providers). */
export function BarList({
  items,
  format,
  color = "var(--color-signal)",
  empty = "No data in this range.",
}: {
  items: { label: ReactNode; value: number; key: string; sub?: ReactNode; color?: string }[];
  format: (v: number) => string;
  color?: string;
  empty?: string;
}) {
  if (!items.length) return <p className="text-[13px] text-fg-faint">{empty}</p>;
  const max = Math.max(...items.map((i) => i.value), 1e-9);
  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li key={item.key}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate text-fg">{item.label}</span>
            <span className="tabular shrink-0 text-fg-muted">
              {format(item.value)}
              {item.sub ? <span className="ml-2 text-fg-faint">{item.sub}</span> : null}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-raised">
            <div className="h-1.5 rounded-full" style={{ width: `${Math.max(2, (item.value / max) * 100)}%`, background: item.color ?? color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Renders JSON payloads as escaped text, never as HTML. */
export function JsonView({ value, className, maxHeight = 360 }: { value: unknown; className?: string; maxHeight?: number }) {
  if (value === null || value === undefined) return <p className="text-xs text-fg-faint">Not captured</p>;
  const truncated = typeof value === "object" && value !== null && (value as { _truncated?: boolean })._truncated === true;
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return (
    <div className={className}>
      {truncated ? (
        <p className="mb-1 text-xs text-warn">
          Truncated: the original payload was {(value as { originalBytes?: number }).originalBytes?.toLocaleString()} bytes. Raise the limit in Settings to keep more.
        </p>
      ) : null}
      <pre
        className={cn("overflow-auto whitespace-pre-wrap break-words rounded-md border border-line bg-ink p-3 font-mono text-[12px] leading-5 text-fg")}
        style={{ maxHeight }}
      >
        {truncated ? (value as { preview: string }).preview : text}
      </pre>
    </div>
  );
}

export const SPAN_COLORS: Record<string, string> = {
  agent: "var(--color-span-agent)",
  llm: "var(--color-span-llm)",
  tool: "var(--color-span-tool)",
  function: "var(--color-span-function)",
  retrieval: "var(--color-span-retrieval)",
  http: "var(--color-span-http)",
  custom: "var(--color-span-custom)",
};

export function SpanTypeTag({ type }: { type: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-fg-muted">
      <span className="inline-block size-2 rounded-sm" style={{ background: SPAN_COLORS[type] ?? SPAN_COLORS.custom }} />
      {type}
    </span>
  );
}
