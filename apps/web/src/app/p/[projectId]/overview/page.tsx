import Link from "next/link";
import { requireProjectPage } from "@/server/authz";
import { agentRankings, errorDistribution, modelUsage, overviewMetrics, timeSeries } from "@/server/queries/metrics";
import { agentFacets, recentActivity } from "@/server/queries/entities";
import { rawSql } from "@/server/db";
import { rangeFrom, str, uuidParam, type SearchParams } from "@/lib/params";
import { formatDuration, formatNumber, formatPercent, formatUsd } from "@/lib/format";
import { EmptyState, PageHeader, Panel, Stat, StatStrip, StatusBadge, buttonVariants, tableClass, tdClass, thClass, trHover } from "@/components/ui";
import { ParamSelect, TimeRangePicker } from "@/components/controls";
import { TimeChart } from "@/components/charts";
import { BarList } from "@/components/data-views";
import { LocalTime } from "@/components/local-time";

export const metadata = { title: "Overview" };

const CATEGORY_LABELS: Record<string, string> = {
  rate_limit: "Rate limits",
  timeout: "Timeouts",
  invalid_response: "Invalid responses",
  llm_error: "LLM API failures",
  tool_error: "Tool failures",
  exception: "Application exceptions",
};

export default async function OverviewPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: SearchParams }) {
  const { projectId } = await params;
  const sp = await searchParams;
  await requireProjectPage(projectId);
  const range = rangeFrom(sp);
  const filters = { agentId: uuidParam(sp.agent), environment: str(sp.env) };

  const [[anyTrace], metrics, series, rankings, models, errors, activity, facets] = await Promise.all([
    rawSql()`select 1 from traces where project_id = ${projectId} limit 1`,
    overviewMetrics(projectId, range, filters),
    timeSeries(projectId, range, filters),
    agentRankings(projectId, range, filters),
    modelUsage(projectId, range, filters),
    errorDistribution(projectId, range, filters),
    recentActivity(projectId, 10),
    agentFacets(projectId),
  ]);
  const base = `/p/${projectId}`;

  return (
    <>
      <PageHeader
        title="Overview"
        description={`Everything your agents did in the selected range, in ${range.bucketLabel} buckets.`}
        actions={
          <>
            <ParamSelect name="agent" placeholder="All agents" options={facets.agents.map((a) => ({ value: a.id, label: `${a.name} (${a.environment})` }))} />
            <ParamSelect name="env" placeholder="All environments" options={facets.environments.map((e) => ({ value: e, label: e }))} />
            <TimeRangePicker />
          </>
        }
      />

      {!anyTrace ? (
        <div className="mb-5">
          <EmptyState
            title="No executions yet"
            action={
              <div className="flex gap-2">
                <Link href={`${base}/integrations`} className={buttonVariants({ variant: "primary" })}>Connect an agent</Link>
                <Link href="/onboarding" className={buttonVariants({ variant: "secondary" })}>Explore demo data</Link>
              </div>
            }
          >
            Create an API key, add the SDK to your agent and run it once. Executions appear here within a few seconds.
          </EmptyState>
        </div>
      ) : null}

      <div className="space-y-4">
        <StatStrip className="grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
          <Stat label="Executions" value={formatNumber(metrics.executions)} sub={metrics.running ? `${metrics.running} running` : "in range"} />
          <Stat label="Successful" value={formatNumber(metrics.successes)} />
          <Stat label="Failed" value={formatNumber(metrics.failures)} tone={metrics.failures ? "bad" : undefined} />
          <Stat label="Active agents" value={formatNumber(metrics.activeAgents)} />
          <Stat label="LLM requests" value={formatNumber(metrics.llmRequests)} />
          <Stat label="Tokens" value={formatNumber(metrics.totalTokens, { compact: true })} />
        </StatStrip>
        <StatStrip className="grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
          <Stat label="Success rate" value={formatPercent(metrics.successRate)} sub="of finished executions" />
          <Stat label="Error rate" value={formatPercent(metrics.errorRate)} tone={metrics.errorRate && metrics.errorRate > 0.05 ? "bad" : undefined} />
          <Stat label="Avg execution time" value={formatDuration(metrics.avgDurationMs)} />
          <Stat label="Avg LLM latency" value={formatDuration(metrics.avgLlmLatencyMs)} />
          <Stat label="Spend, reported" value={formatUsd(metrics.costProviderUsd)} sub="from providers or SDK" />
          <Stat label="Spend, estimated" value={formatUsd(metrics.costEstimatedUsd)} sub="from your model prices" />
        </StatStrip>

        <div className="grid gap-4 xl:grid-cols-2">
          <Panel title="Executions and failures">
            <TimeChart
              kind="bar"
              stacked={false}
              data={series.map((p) => ({ t: p.t, executions: p.executions - p.errors, errors: p.errors }))}
              series={[
                { key: "executions", label: "Succeeded or running", color: "#8b7bff" },
                { key: "errors", label: "Failed", color: "#f0616d" },
              ]}
            />
          </Panel>
          <Panel title="Spend" description="Reported and estimated cost combined. See Costs for the split.">
            <TimeChart data={series} series={[{ key: "cost", label: "Spend", color: "#3fb68b" }]} format="usd" />
          </Panel>
          <Panel title="Token consumption">
            <TimeChart data={series} series={[{ key: "tokens", label: "Tokens", color: "#5aa9f0" }]} />
          </Panel>
          <Panel title="Average LLM latency">
            <TimeChart data={series} series={[{ key: "avgLatency", label: "Avg latency", color: "#e8b04b" }]} format="duration" />
          </Panel>
        </div>

        <div className="grid gap-4 xl:grid-cols-3">
          <Panel title="Agent performance" className="xl:col-span-2" bodyClassName="p-0 overflow-x-auto">
            {rankings.length ? (
              <table className={tableClass}>
                <thead>
                  <tr>
                    <th className={thClass}>Agent</th>
                    <th className={thClass + " text-right"}>Executions</th>
                    <th className={thClass + " text-right"}>Success rate</th>
                    <th className={thClass + " text-right"}>Avg time</th>
                    <th className={thClass + " text-right"}>Spend</th>
                  </tr>
                </thead>
                <tbody>
                  {rankings.map((r) => (
                    <tr key={r.agentId} className={trHover}>
                      <td className={tdClass}>
                        <Link href={`${base}/agents/${r.agentId}`} className="text-fg hover:text-signal-strong">{r.name}</Link>
                        <span className="ml-2 text-xs text-fg-faint">{r.environment}</span>
                      </td>
                      <td className={tdClass + " tabular text-right"}>{formatNumber(r.executions)}</td>
                      <td className={tdClass + " tabular text-right " + (r.successRate !== null && r.successRate < 0.95 ? "text-bad" : "")}>{formatPercent(r.successRate)}</td>
                      <td className={tdClass + " tabular text-right"}>{formatDuration(r.avgDurationMs)}</td>
                      <td className={tdClass + " tabular text-right"}>{formatUsd(r.costUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="p-4 text-[13px] text-fg-faint">No agent executions in this range.</p>
            )}
          </Panel>
          <div className="space-y-4">
            <Panel title="Model usage" description="LLM requests by model">
              <BarList
                items={models.slice(0, 6).map((m) => ({ key: `${m.provider}-${m.model}`, label: m.model, value: m.requests, sub: formatUsd(m.costUsd) }))}
                format={(v) => formatNumber(v)}
                color="#5aa9f0"
              />
            </Panel>
            <Panel title="Errors by type">
              <BarList
                items={errors.map((e) => ({ key: e.category, label: CATEGORY_LABELS[e.category] ?? e.category, value: e.count }))}
                format={(v) => formatNumber(v)}
                color="#f0616d"
                empty="No errors in this range."
              />
            </Panel>
          </div>
        </div>

        <Panel
          title="Recent executions"
          actions={<Link href={`${base}/traces`} className="text-xs text-fg-muted hover:text-fg">All traces</Link>}
          bodyClassName="p-0"
        >
          {activity.length ? (
            <ul>
              {activity.map((a) => (
                <li key={a.id} className="border-b border-line/70 last:border-0">
                  <Link href={`${base}/traces/${encodeURIComponent(a.id)}`} className="flex items-center gap-3 px-4 py-2 text-[13px] hover:bg-raised/60">
                    <StatusBadge status={a.status} />
                    <span className="min-w-0 flex-1 truncate text-fg">{a.name ?? a.id}</span>
                    <span className="hidden truncate text-fg-muted sm:inline">{a.agentName ?? "Unassigned"}</span>
                    <span className="tabular w-20 text-right text-fg-muted">{formatDuration(a.durationMs)}</span>
                    <span className="tabular hidden w-20 text-right text-fg-muted md:inline">{formatUsd(a.costUsd)}</span>
                    <span className="w-24 text-right text-xs text-fg-faint"><LocalTime iso={a.startedAt} relative /></span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="p-4 text-[13px] text-fg-faint">Nothing has run yet.</p>
          )}
        </Panel>
      </div>
    </>
  );
}
