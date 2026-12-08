import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { can, requireProjectPage } from "@/server/authz";
import { getTrace } from "@/server/queries/entities";
import { formatDuration, formatNumber, formatUsd } from "@/lib/format";
import { Badge, Panel, Stat, StatStrip, StatusBadge } from "@/components/ui";
import { JsonView } from "@/components/data-views";
import { TraceWaterfall } from "@/components/trace-waterfall";
import { DeleteTraceButton } from "@/components/forms/trace-actions";
import { LocalTime } from "@/components/local-time";

export const metadata = { title: "Trace" };

export default async function TracePage({ params }: { params: Promise<{ projectId: string; traceId: string }> }) {
  const { projectId, traceId } = await params;
  const ctx = await requireProjectPage(projectId);
  const trace = await getTrace(projectId, decodeURIComponent(traceId));
  if (!trace) notFound();
  const base = `/p/${projectId}`;

  return (
    <>
      <Link href={`${base}/traces`} className="mb-3 inline-flex items-center gap-1 text-xs text-fg-muted hover:text-fg">
        <ArrowLeft className="size-3.5" /> Traces
      </Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-lg font-semibold tracking-tight">{trace.name ?? "Untitled execution"}</h1>
            <StatusBadge status={trace.status} />
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-fg-muted">
            {trace.agentId ? (
              <Link href={`${base}/agents/${trace.agentId}`} className="hover:text-fg">{trace.agentName}</Link>
            ) : (
              <span>No agent</span>
            )}
            {trace.environment ? <Badge>{trace.environment}</Badge> : null}
            <span><LocalTime iso={trace.startedAt} /></span>
            <code className="font-mono text-xs text-fg-faint">{trace.id}</code>
          </p>
        </div>
        {can(ctx.role, "deleteData") ? <DeleteTraceButton projectId={projectId} traceId={trace.id} /> : null}
      </div>

      <StatStrip className="mb-4 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Duration" value={formatDuration(trace.durationMs)} />
        <Stat label="Spans" value={formatNumber(trace.spanCount)} sub={trace.errorCount ? `${trace.errorCount} with errors` : undefined} />
        <Stat label="LLM calls" value={formatNumber(trace.llmCalls)} />
        <Stat label="Tokens" value={formatNumber(trace.totalTokens)} sub={`${formatNumber(trace.promptTokens)} in, ${formatNumber(trace.completionTokens)} out`} />
        <Stat label="Cost" value={formatUsd(trace.costUsd)} sub={trace.costEstimated ? "includes estimates" : "reported"} />
        <Stat label="User" value={<span className="text-base">{trace.userId ?? "—"}</span>} sub={trace.sessionId ? `session ${trace.sessionId}` : undefined} />
      </StatStrip>

      {trace.error ? (
        <div className="mb-4 rounded-md border border-bad/30 bg-bad-dim px-4 py-3">
          <div className="text-[13px] font-medium text-bad">{trace.error.type ?? "Error"}</div>
          <p className="mt-0.5 text-[13px] text-fg">{trace.error.message}</p>
        </div>
      ) : null}

      <Panel title="Timeline" description="Click a span to inspect its payloads, tokens and errors." className="mb-4" bodyClassName="p-0">
        <TraceWaterfall spans={trace.spans} traceStart={trace.startedAt} traceEnd={trace.endedAt} projectId={projectId} />
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Execution input">
          <JsonView value={trace.input} />
        </Panel>
        <Panel title="Execution output">
          <JsonView value={trace.output} />
        </Panel>
      </div>
      {trace.metadata || trace.tags.length ? (
        <Panel title="Metadata and tags" className="mt-4">
          {trace.tags.length ? (
            <div className="mb-3 flex flex-wrap gap-1">
              {trace.tags.map((t) => (
                <Badge key={t}>{t}</Badge>
              ))}
            </div>
          ) : null}
          <JsonView value={trace.metadata} />
        </Panel>
      ) : null}
    </>
  );
}
