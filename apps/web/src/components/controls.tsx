"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, X } from "lucide-react";
import { Button, Input, Select, cn } from "./ui";

const PRESETS = [
  { key: "15m", label: "15m" },
  { key: "1h", label: "1h" },
  { key: "24h", label: "24h" },
  { key: "7d", label: "7d" },
  { key: "30d", label: "30d" },
];

function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const offset = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - offset).toISOString().slice(0, 16);
}

export function useUrlParams() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const update = (patch: Record<string, string | null | undefined>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === undefined || v === "") next.delete(k);
      else next.set(k, v);
    }
    next.delete("cursor");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  return { params, update };
}

export function TimeRangePicker() {
  const { params, update } = useUrlParams();
  const hasCustom = params.has("from") && params.has("to");
  const current = hasCustom ? "custom" : (params.get("range") ?? "24h");
  const [customOpen, setCustomOpen] = useState(false);
  const [from, setFrom] = useState(toLocalInput(params.get("from")));
  const [to, setTo] = useState(toLocalInput(params.get("to")));
  const [error, setError] = useState<string | null>(null);

  function applyCustom() {
    const f = new Date(from);
    const t = new Date(to);
    if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime()) || f >= t) {
      setError("Pick a start before the end.");
      return;
    }
    setError(null);
    setCustomOpen(false);
    update({ range: null, from: f.toISOString(), to: t.toISOString() });
  }

  return (
    <div className="relative flex items-center gap-2">
      <div role="group" aria-label="Time range" className="inline-flex rounded-md border border-line-strong bg-panel p-0.5">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            aria-pressed={current === p.key}
            onClick={() => update({ range: p.key, from: null, to: null })}
            className={cn(
              "tabular rounded px-2 py-0.5 text-xs",
              current === p.key ? "bg-raised text-fg" : "text-fg-muted hover:text-fg",
            )}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={current === "custom"}
          aria-expanded={customOpen}
          onClick={() => setCustomOpen((v) => !v)}
          className={cn("rounded px-2 py-0.5 text-xs", current === "custom" ? "bg-raised text-fg" : "text-fg-muted hover:text-fg")}
        >
          Custom
        </button>
      </div>
      {customOpen ? (
        <div className="absolute right-0 top-9 z-30 w-72 space-y-2 rounded-md border border-line-strong bg-raised p-3 shadow-xl shadow-black/40">
          <label className="block text-xs text-fg-muted">
            From
            <Input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1" />
          </label>
          <label className="block text-xs text-fg-muted">
            To
            <Input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1" />
          </label>
          {error ? <p className="text-xs text-bad">{error}</p> : null}
          <div className="flex justify-end gap-2 pt-1">
            <Button size="sm" variant="ghost" onClick={() => setCustomOpen(false)}>Cancel</Button>
            <Button size="sm" variant="primary" onClick={applyCustom}>Apply range</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ParamSelect({ name, options, placeholder, className }: { name: string; options: { value: string; label: string }[]; placeholder: string; className?: string }) {
  const { params, update } = useUrlParams();
  return (
    <Select aria-label={placeholder} value={params.get(name) ?? ""} onChange={(e) => update({ [name]: e.target.value })} className={cn("w-auto min-w-36", className)}>
      <option value="">{placeholder}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </Select>
  );
}

export function ParamSearch({ name = "q", placeholder }: { name?: string; placeholder: string }) {
  const { params, update } = useUrlParams();
  const [value, setValue] = useState(params.get(name) ?? "");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <div className="relative">
      <Input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        maxLength={200}
        onChange={(e) => {
          const v = e.target.value;
          setValue(v);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => update({ [name]: v.trim() || null }), 300);
        }}
        className="w-64 pr-7"
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setValue("");
            update({ [name]: null });
          }}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-fg-faint hover:text-fg"
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export function CopyButton({ value, label = "Copy", className }: { value: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          setCopied(false);
        }
      }}
      aria-label={copied ? "Copied" : label}
    >
      {copied ? <Check className="text-ok" /> : <Copy />}
      {copied ? "Copied" : label}
    </Button>
  );
}

export function CodeBlock({ code, language }: { code: string; language?: string }) {
  return (
    <div className="relative rounded-md border border-line bg-ink">
      <div className="flex items-center justify-between border-b border-line px-3 py-1">
        <span className="text-[11px] text-fg-faint">{language}</span>
        <CopyButton value={code} />
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[12px] leading-5 text-fg">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/** Accessible modal built on the native <dialog> element. */
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className={cn("m-auto w-[calc(100%-2rem)] rounded-lg border border-line-strong bg-panel p-0 text-fg", wide ? "max-w-2xl" : "max-w-md")}
    >
      {open ? (
        <div>
          <header className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="text-sm font-semibold">{title}</h2>
            <button type="button" onClick={onClose} className="rounded p-1 text-fg-muted hover:bg-hover hover:text-fg" aria-label="Close">
              <X className="size-4" />
            </button>
          </header>
          <div className="max-h-[70vh] overflow-y-auto px-4 py-4">{children}</div>
          {footer ? <footer className="flex justify-end gap-2 border-t border-line px-4 py-3">{footer}</footer> : null}
        </div>
      ) : null}
    </dialog>
  );
}
