"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Pause, Play, Trash2 } from "lucide-react";
import { formatDuration, formatNumber, formatUsd } from "@/lib/format";
import { Badge, Button, Select, cn } from "./ui";

interface LiveEvent {
  kind: string;
  traceId: string;
  name: string;
  status: string;
  agent?: string;
  environment?: string;
  model?: string;
  spanType?: string;
  tokens?: number;
  costUsd?: number;
  durationMs?: number;
  at?: string;
}

const KIND_LABEL: Record<string, { label: string; tone: "info" | "ok" | "bad" | "signal" | "warn" | "neutral" }> = {
  "execution.started": { label: "Started", tone: "info" },
  "execution.completed": { label: "Completed", tone: "ok" },
  "execution.failed": { label: "Failed", tone: "bad" },
  "llm.request": { label: "LLM call", tone: "signal" },
  "tool.call": { label: "Tool call", tone: "warn" },
  "span.failed": { label: "Span failed", tone: "bad" },
};

const MAX_EVENTS = 300;

export function LiveFeed({ projectId, agents, environments }: { projectId: string; agents: string[]; environments: string[] }) {
  const [events, setEvents] = useState<(LiveEvent & { key: number })[]>([]);
  const [connection, setConnection] = useState<"connecting" | "open" | "closed">("connecting");
  const [paused, setPaused] = useState(false);
  const [filters, setFilters] = useState({ kind: "", status: "", agent: "", environment: "" });
  const pausedRef = useRef(paused);
  const buffer = useRef<(LiveEvent & { key: number })[]>([]);
  const counter = useRef(0);
  const [dropped, setDropped] = useState(0);
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    const source = new EventSource(`/api/projects/${projectId}/live`);
    source.addEventListener("ready", () => setConnection("open"));
    source.addEventListener("activity", (message) => {
      try {
        const data = JSON.parse((message as MessageEvent<string>).data) as { events: LiveEvent[]; total: number };
        const incoming = data.events.map((e) => ({ ...e, key: counter.current++ }));
        if (data.total > data.events.length) setDropped((d) => d + (data.total - data.events.length));
        if (pausedRef.current) {
          buffer.current = [...incoming.reverse(), ...buffer.current].slice(0, MAX_EVENTS);
          setWaiting(buffer.current.length);
        } else {
          setEvents((prev) => [...incoming.reverse(), ...prev].slice(0, MAX_EVENTS));
        }
      } catch {
        // ignore malformed message
      }
    });
    source.onerror = () => setConnection(source.readyState === EventSource.CLOSED ? "closed" : "connecting");
    source.onopen = () => setConnection("open");
    return () => source.close();
  }, [projectId]);

  const resume = () => {
    setEvents((prev) => [...buffer.current, ...prev].slice(0, MAX_EVENTS));
    buffer.current = [];
    setWaiting(0);
    setPaused(false);
  };

  const visible = useMemo(
    () =>
      events.filter(
        (e) =>
          (!filters.kind || e.kind === filters.kind) &&
          (!filters.status || e.status === filters.status) &&
          (!filters.agent || e.agent === filters.agent) &&
          (!filters.environment || e.environment === filters.environment),
      ),
    [events, filters],
  );

  return (
    <div className="rounded-lg border border-line bg-panel">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <span className="mr-1 inline-flex items-center gap-1.5 text-xs text-fg-muted" role="status">
          <span className={cn("inline-block size-2 rounded-full", connection === "open" ? "bg-ok" : connection === "connecting" ? "bg-warn" : "bg-bad")} />
          {connection === "open" ? (paused ? `Paused, ${waiting} waiting` : "Connected") : connection === "connecting" ? "Connecting…" : "Disconnected"}
        </span>
        <Select aria-label="Event type" className="w-auto" value={filters.kind} onChange={(e) => setFilters({ ...filters, kind: e.target.value })}>
          <option value="">All events</option>
          {Object.entries(KIND_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </Select>
        <Select aria-label="Status" className="w-auto" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
          <option value="">Any status</option>
          <option value="success">Success</option>
          <option value="ok">OK</option>
          <option value="error">Error</option>
          <option value="running">Running</option>
        </Select>
        <Select aria-label="Agent" className="w-auto" value={filters.agent} onChange={(e) => setFilters({ ...filters, agent: e.target.value })}>
          <option value="">All agents</option>
          {agents.map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </Select>
        <Select aria-label="Environment" className="w-auto" value={filters.environment} onChange={(e) => setFilters({ ...filters, environment: e.target.value })}>
          <option value="">All environments</option>
          {environments.map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </Select>
        <div className="ml-auto flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => (paused ? resume() : setPaused(true))}>
            {paused ? <Play /> : <Pause />} {paused ? "Resume" : "Pause"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setEvents([])}>
            <Trash2 /> Clear
          </Button>
        </div>
      </div>
      {dropped > 0 ? <p className="border-b border-line px-3 py-1.5 text-xs text-fg-faint">{formatNumber(dropped)} events were summarised during bursts and are not listed individually. They are all stored.</p> : null}
      {visible.length ? (
        <ul aria-live="polite" className="max-h-[70vh] overflow-y-auto font-mono text-[12px]">
          {visible.map((e) => {
            const meta = KIND_LABEL[e.kind] ?? { label: e.kind, tone: "neutral" as const };
            return (
              <li key={e.key} className="border-b border-line/50 last:border-0">
                <Link href={`/p/${projectId}/traces/${encodeURIComponent(e.traceId)}`} className="grid grid-cols-[72px_96px_1fr] items-center gap-3 px-3 py-1.5 hover:bg-raised/60 md:grid-cols-[72px_96px_minmax(0,1fr)_160px_200px]">
                  <span className="tabular text-fg-faint">{e.at ? new Date(e.at).toLocaleTimeString("en-US", { hour12: false }) : ""}</span>
                  <Badge tone={meta.tone} className="justify-self-start font-sans">{meta.label}</Badge>
                  <span className="truncate text-fg">{e.name}</span>
                  <span className="hidden truncate text-fg-muted md:block">{e.agent ?? e.model ?? ""}</span>
                  <span className="tabular hidden text-right text-fg-muted md:block">
                    {[e.durationMs !== undefined ? formatDuration(e.durationMs) : null, e.tokens ? `${formatNumber(e.tokens)} tok` : null, e.costUsd ? formatUsd(e.costUsd) : null]
                      .filter(Boolean)
                      .join("  ")}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-4 py-10 text-center text-[13px] text-fg-faint">
          {connection === "open" ? "Waiting for activity. Run your agent and events appear here instantly." : "Connecting to the live stream…"}
        </p>
      )}
    </div>
  );
}
