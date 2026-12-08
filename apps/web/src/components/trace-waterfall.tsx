"use client";

import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { SpanRow } from "@/server/queries/entities";
import { formatDuration, formatNumber, formatUsd } from "@/lib/format";
import { LocalTime } from "./local-time";
import { JsonView, SPAN_COLORS, SpanTypeTag } from "./data-views";
import { Badge, StatusBadge, cn } from "./ui";

interface Node {
  span: SpanRow;
  depth: number;
  children: Node[];
}

function buildTree(spans: SpanRow[]): Node[] {
  const byId = new Map<string, Node>();
  for (const span of spans) byId.set(span.id, { span, depth: 0, children: [] });
  const roots: Node[] = [];
  for (const node of byId.values()) {
    const parent = node.span.parentId ? byId.get(node.span.parentId) : undefined;
    if (parent && parent !== node) parent.children.push(node);
    else roots.push(node);
  }
  const sort = (nodes: Node[], depth: number) => {
    nodes.sort((a, b) => a.span.startedAt.localeCompare(b.span.startedAt));
    for (const n of nodes) {
      n.depth = depth;
      sort(n.children, depth + 1);
    }
  };
  sort(roots, 0);
  return roots;
}

function flatten(nodes: Node[], collapsed: Set<string>, out: Node[] = []): Node[] {
  for (const n of nodes) {
    out.push(n);
    if (!collapsed.has(n.span.id)) flatten(n.children, collapsed, out);
  }
  return out;
}

export function TraceWaterfall({ spans, traceStart, traceEnd, projectId }: { spans: SpanRow[]; traceStart: string; traceEnd: string | null; projectId: string }) {
  const tree = useMemo(() => buildTree(spans), [spans]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const firstError = spans.find((s) => s.status === "error");
  const [selectedId, setSelectedId] = useState<string | null>(firstError?.id ?? tree[0]?.span.id ?? null);
  const rows = flatten(tree, collapsed);

  const start = Math.min(new Date(traceStart).getTime(), ...spans.map((s) => new Date(s.startedAt).getTime()));
  const end = Math.max(
    traceEnd ? new Date(traceEnd).getTime() : start,
    ...spans.map((s) => new Date(s.endedAt ?? s.startedAt).getTime()),
    start + 1,
  );
  const total = end - start;
  const selected = spans.find((s) => s.id === selectedId) ?? null;

  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (!spans.length) {
    return <p className="p-4 text-[13px] text-fg-faint">This trace has no spans yet. Spans appear when they end.</p>;
  }

  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="grid min-h-[420px] lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <div className="min-w-0 border-line lg:border-r">
        <div className="grid grid-cols-[minmax(180px,40%)_1fr] border-b border-line text-[11px] text-fg-faint">
          <div className="px-3 py-1.5">Span</div>
          <div className="relative px-3 py-1.5">
            {ticks.map((t) => (
              <span key={t} className="tabular absolute top-1.5" style={{ left: `calc(${t * 100}% - ${t === 1 ? 40 : t === 0 ? -12 : 14}px)` }}>
                {t === 0 ? "0" : formatDuration(total * t)}
              </span>
            ))}
            &nbsp;
          </div>
        </div>
        <ul role="tree" aria-label="Spans" className="max-h-[640px] overflow-y-auto">
          {rows.map(({ span, depth, children }) => {
            const s = new Date(span.startedAt).getTime() - start;
            const dur = span.durationMs ?? (span.endedAt ? new Date(span.endedAt).getTime() - new Date(span.startedAt).getTime() : 0);
            const left = (s / total) * 100;
            const width = Math.max((dur / total) * 100, 0.4);
            const isSelected = span.id === selectedId;
            return (
              <li
                key={span.id}
                role="treeitem"
                aria-selected={isSelected}
                aria-expanded={children.length ? !collapsed.has(span.id) : undefined}
                className={cn("grid cursor-pointer grid-cols-[minmax(180px,40%)_1fr] border-b border-line/50 text-[13px]", isSelected ? "bg-raised" : "hover:bg-raised/50")}
                onClick={() => setSelectedId(span.id)}
              >
                <div className="flex min-w-0 items-center gap-1 py-1.5 pr-2" style={{ paddingLeft: 8 + depth * 14 }}>
                  {children.length ? (
                    <button
                      type="button"
                      aria-label={collapsed.has(span.id) ? "Expand" : "Collapse"}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggle(span.id);
                      }}
                      className="rounded p-0.5 text-fg-faint hover:text-fg"
                    >
                      <ChevronRight className={cn("size-3.5 transition-transform", !collapsed.has(span.id) && "rotate-90")} />
                    </button>
                  ) : (
                    <span className="w-[18px]" />
                  )}
                  <span className="inline-block size-2 shrink-0 rounded-sm" style={{ background: SPAN_COLORS[span.type] ?? SPAN_COLORS.custom }} />
                  <span className={cn("truncate", span.status === "error" ? "text-bad" : "text-fg")}>{span.name}</span>
                  {span.model ? <span className="hidden truncate text-[11px] text-fg-faint xl:inline">{span.model}</span> : null}
                </div>
                <div className="relative py-1.5 pr-3">
                  <div className="absolute inset-y-0 left-0 right-3">
                    <div
                      className="absolute top-1/2 h-3 -translate-y-1/2 rounded-sm"
                      style={{
                        left: `${left}%`,
                        width: `${width}%`,
                        background: span.status === "error" ? "var(--color-bad)" : (SPAN_COLORS[span.type] ?? SPAN_COLORS.custom),
                        opacity: isSelected ? 1 : 0.75,
                      }}
                    />
                    <span
                      className="tabular absolute top-1/2 -translate-y-1/2 whitespace-nowrap text-[11px] text-fg-muted"
                      style={left + width > 75 ? { right: `${100 - left + 1}%` } : { left: `calc(${left + width}% + 6px)` }}
                    >
                      {span.status === "running" ? "running" : formatDuration(dur)}
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      <SpanDetail span={selected} projectId={projectId} />
    </div>
  );
}

function SpanDetail({ span, projectId }: { span: SpanRow | null; projectId: string }) {
  const [tab, setTab] = useState<"io" | "meta">("io");
  if (!span) return <p className="p-4 text-[13px] text-fg-faint">Select a span to inspect it.</p>;
  const facts: [string, React.ReactNode][] = [
    ["Type", <SpanTypeTag key="t" type={span.type} />],
    ["Status", <StatusBadge key="s" status={span.status} />],
    ["Started", <LocalTime key="st" iso={span.startedAt} />],
    ["Duration", formatDuration(span.durationMs)],
  ];
  if (span.model) facts.push(["Model", `${span.provider ? span.provider + " / " : ""}${span.model}`]);
  if (span.totalTokens !== null)
    facts.push(["Tokens", `${formatNumber(span.promptTokens)} in, ${formatNumber(span.completionTokens)} out (${formatNumber(span.totalTokens)})`]);
  if (span.costUsd !== null)
    facts.push([
      "Cost",
      <span key="c" className="inline-flex items-center gap-1.5">
        {formatUsd(span.costUsd)}
        <Badge tone={span.costSource === "estimated" ? "warn" : "neutral"}>{span.costSource === "estimated" ? "Estimated" : "Reported"}</Badge>
      </span>,
    ]);
  facts.push(["Span ID", <code key="id" className="font-mono text-xs">{span.id}</code>]);
  if (span.parentId) facts.push(["Parent", <code key="p" className="font-mono text-xs">{span.parentId}</code>]);

  return (
    <div className="min-w-0 p-4">
      <h3 className="mb-3 truncate text-sm font-semibold">{span.name}</h3>
      <dl className="mb-4 grid grid-cols-[96px_1fr] gap-x-3 gap-y-1.5 text-[13px]">
        {facts.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-fg-muted">{k}</dt>
            <dd className="tabular min-w-0 break-words text-fg">{v}</dd>
          </div>
        ))}
      </dl>
      {span.error ? (
        <div className="mb-4 rounded-md border border-bad/30 bg-bad-dim p-3">
          <div className="text-[13px] font-medium text-bad">{span.error.type ?? "Error"}</div>
          <p className="mt-1 break-words text-[13px] text-fg">{span.error.message}</p>
          {span.error.stack ? <pre className="mt-2 max-h-48 overflow-auto font-mono text-[11px] leading-4 text-fg-muted">{span.error.stack}</pre> : null}
          {span.error.groupId ? (
            <Link href={`/p/${projectId}/errors/${span.error.groupId}`} className="mt-2 inline-block text-xs text-signal-strong hover:underline">
              See every occurrence of this error
            </Link>
          ) : null}
        </div>
      ) : null}
      <div role="tablist" className="mb-2 flex gap-1 border-b border-line">
        {(["io", "meta"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            type="button"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn("-mb-px border-b-2 px-2 py-1.5 text-[13px]", tab === t ? "border-signal text-fg" : "border-transparent text-fg-muted hover:text-fg")}
          >
            {t === "io" ? "Input and output" : "Metadata"}
          </button>
        ))}
      </div>
      {tab === "io" ? (
        <div className="space-y-3">
          <div>
            <div className="mb-1 text-xs text-fg-muted">Input</div>
            <JsonView value={span.input} maxHeight={240} />
          </div>
          <div>
            <div className="mb-1 text-xs text-fg-muted">Output</div>
            <JsonView value={span.output} maxHeight={240} />
          </div>
        </div>
      ) : (
        <JsonView value={span.metadata} />
      )}
    </div>
  );
}
