import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { can, requireProjectPage } from "@/server/authz";
import { getAgent, listErrorGroups, listTraces } from "@/server/queries/entities";
import { modelUsage, overviewMetrics, timeSeries } from "@/server/queries/metrics";
import { rangeFrom, type SearchParams } from "@/lib/params";
import { formatDuration, formatNumber, formatPercent, formatUsd } from "@/lib/format";
import { Badge, Panel, Stat, StatStrip, StatusBadge, tableClass, tdClass, thClass, trHover } from "@/components/ui";
import { TimeRangePicker } from "@/components/controls";
import { TimeChart } from "@/components/charts";
import { BarList } from "@/components/data-views";
import { AgentActions } from "@/components/forms/agent-forms";
import { LocalTime } from "@/components/local-time";

export const metadata = { title: "Agent" };

export default async function AgentPage({ params, searchParams }: { params: Promise<{ projectId: string; agentId: string }>; searchParams: SearchParams }) {
  const { projectId, agentId } = await params;
  const sp = await searchParams;
  const ctx = await requireProjectPage(projectId);
  const agent = await getAgent(projectId, agentId);
  if (!agent) notFound();
  const range = rangeFrom(sp);
  const filters = { agentId };
  const [metrics, series, traces, errors, models] = await Promise.all([
    overviewMetrics(projectId, range, filters),
    timeSeries(projectId, range, filters),
    listTraces(projectId, range, { agentId, limit: 15 }),
    listErrorGroups(projectId, range, { agentId }),
    modelUsage(projectId, range, filters),
  ]);
  const base = `/p/${projectId}`;

  return (
    <>
      <Link href={`${base}/agents`} className="mb-3 inline-flex items-center gap-1 text-xs text-fg-muted hover:text-fg">
        <ArrowLeft className="size-3.5" /> Agents
      </Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight">{agent.name}</h1>
            <Badge tone={agent.environment === "production" ? "signal" : "neutral"}>{agent.environment}</Badge>
            <StatusBadge status={agent.status} />
          </div>
          <p className="mt-1 max-w-2xl text-[13px] text-fg-muted">{agent.description ?? "No description yet."}</p>
          <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-fg-faint">
            <div>Framework <span className="text-fg-muted">{agent.framework ?? "—"}</span></div>
            <div>Model <span className="text-fg-muted">{agent.model ?? "—"}</span></div>
            <div>First seen <span className="text-fg-muted"><LocalTime iso={agent.firstSeenAt} relative /></span></div>
            <div>Last active <span className="text-fg-muted"><LocalTime iso={agent.lastActiveAt} relative /></span></div>
            <div>Agent ID <code className="font-mono text-fg-muted">{agent.id}</code></div>
          </dl>
        </div>
        <div className="flex items-center gap-2">
          <TimeRangePicker />
          {can(ctx.role, "manageAgents") ? <AgentActions projectId={projectId} agent={agent} /> : null}
        </div>
      </div>

      <StatStrip className="mb-4 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Executions" value={formatNumber(metrics.executions)} sub={`${formatNumber(agent.totalExecutions)} all time`} />
        <Stat label="Success rate" value={formatPercent(metrics.successRate)} />
        <Stat label="Failed" value={formatNumber(metrics.failures)} tone={metrics.failures ? "bad" : undefined} />
        <Stat label="Avg execution time" value={formatDuration(metrics.avgDurationMs)} />
        <Stat label="Tokens" value={formatNumber(metrics.totalTokens, { compact: true })} />
        <Stat label="Spend" value={formatUsd(metrics.costUsd)} sub={metrics.costEstimatedUsd ? `${formatUsd(metrics.costEstimatedUsd)} estimated` : undefined} />
      </StatStrip>

      <div className="mb-4 grid gap-4 xl:grid-cols-3">
        <Panel title="Executions and failures" className="xl:col-span-2">
          <TimeChart
            kind="bar"
            data={series.map((p) => ({ t: p.t, ok: p.executions - p.errors, errors: p.errors }))}
            series={[
              { key: "ok", label: "Succeeded or running", color: "#8b7bff" },
              { key: "errors", label: "Failed", color: "#f0616d" },
            ]}
          />
        </Panel>
        <Panel title="Models used">
          <BarList items={models.map((m) => ({ key: m.model, label: m.model, value: m.requests, sub: formatUsd(m.costUsd) }))} format={(v) => `${formatNumber(v)} calls`} color="#5aa9f0" />
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Recent executions" className="xl:col-span-2" bodyClassName="p-0 overflow-x-auto">
          {traces.items.length ? (
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>Status</th>
                  <th className={thClass}>Execution</th>
                  <th className={thClass}>Started</th>
                  <th className={thClass + " text-right"}>Duration</th>
                  <th className={thClass + " text-right"}>Cost</th>
                </tr>
              </thead>
              <tbody>
                {traces.items.map((t) => (
                  <tr key={t.id} className={trHover}>
                    <td className={tdClass}><StatusBadge status={t.status} /></td>
                    <td className={tdClass + " max-w-64"}>
                      <Link href={`${base}/traces/${encodeURIComponent(t.id)}`} className="block truncate hover:text-signal-strong">{t.name ?? t.id}</Link>
                    </td>
                    <td className={tdClass + " tabular whitespace-nowrap text-fg-muted"}><LocalTime iso={t.startedAt} /></td>
                    <td className={tdClass + " tabular text-right"}>{formatDuration(t.durationMs)}</td>
                    <td className={tdClass + " tabular text-right"}>{formatUsd(t.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="p-4 text-[13px] text-fg-faint">No executions in this range.</p>
          )}
        </Panel>
        <Panel title="Errors" bodyClassName="p-0">
          {errors.length ? (
            <ul>
              {errors.slice(0, 8).map((e) => (
                <li key={e.id} className="border-b border-line/70 last:border-0">
                  <Link href={`${base}/errors/${e.id}`} className="block px-4 py-2 hover:bg-raised/60">
                    <div className="flex items-center justify-between gap-2 text-[13px]">
                      <span className="truncate text-bad">{e.type}</span>
                      <span className="tabular shrink-0 text-xs text-fg-muted">{e.rangeCount}×</span>
                    </div>
                    <p className="truncate text-xs text-fg-muted">{e.message}</p>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="p-4 text-[13px] text-fg-faint">No errors in this range.</p>
          )}
        </Panel>
      </div>
    </>
  );
}
