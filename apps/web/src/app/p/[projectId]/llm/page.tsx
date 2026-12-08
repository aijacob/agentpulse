import Link from "next/link";
import { requireProjectPage } from "@/server/authz";
import { latencyPercentiles, modelUsage, providerUsage, timeSeries } from "@/server/queries/metrics";
import { rangeFrom, type SearchParams } from "@/lib/params";
import { formatDuration, formatNumber, formatPercent, formatUsd } from "@/lib/format";
import { Badge, EmptyState, PageHeader, Panel, Stat, StatStrip, tableClass, tdClass, thClass, trHover } from "@/components/ui";
import { TimeRangePicker } from "@/components/controls";
import { TimeChart } from "@/components/charts";
import { BarList } from "@/components/data-views";

export const metadata = { title: "LLM usage" };

export default async function LlmPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: SearchParams }) {
  const { projectId } = await params;
  const sp = await searchParams;
  await requireProjectPage(projectId);
  const range = rangeFrom(sp);
  const [models, providers, series, pct] = await Promise.all([
    modelUsage(projectId, range),
    providerUsage(projectId, range),
    timeSeries(projectId, range),
    latencyPercentiles(projectId, range),
  ]);
  const totals = models.reduce(
    (acc, m) => ({
      requests: acc.requests + m.requests,
      failed: acc.failed + m.failed,
      rateLimited: acc.rateLimited + m.rateLimited,
      prompt: acc.prompt + m.promptTokens,
      completion: acc.completion + m.completionTokens,
      cost: acc.cost + m.costUsd,
    }),
    { requests: 0, failed: 0, rateLimited: 0, prompt: 0, completion: 0, cost: 0 },
  );

  return (
    <>
      <PageHeader
        title="LLM usage"
        description="Every model call recorded as an LLM span: volume, tokens, latency, failures and rate limits by provider and model."
        actions={<TimeRangePicker />}
      />
      <StatStrip className="mb-4 grid-cols-2 md:grid-cols-4 xl:grid-cols-8">
        <Stat label="Requests" value={formatNumber(totals.requests)} />
        <Stat label="Failed" value={formatNumber(totals.failed)} sub={formatPercent(totals.requests ? totals.failed / totals.requests : null)} tone={totals.failed ? "bad" : undefined} />
        <Stat label="Rate limited" value={formatNumber(totals.rateLimited)} tone={totals.rateLimited ? "bad" : undefined} />
        <Stat label="Prompt tokens" value={formatNumber(totals.prompt, { compact: true })} />
        <Stat label="Completion tokens" value={formatNumber(totals.completion, { compact: true })} />
        <Stat label="p50 latency" value={formatDuration(pct.p50)} />
        <Stat label="p95 latency" value={formatDuration(pct.p95)} />
        <Stat label="p99 latency" value={formatDuration(pct.p99)} />
      </StatStrip>

      {!models.length ? (
        <EmptyState title="No LLM calls in this range">
          Record model calls as spans of type <code className="font-mono">llm</code>, or wrap your OpenAI or Anthropic client with the SDK integration. See{" "}
          <Link href={`/p/${projectId}/integrations`} className="text-signal-strong hover:underline">Integrations</Link>.
        </EmptyState>
      ) : (
        <>
          <div className="mb-4 grid gap-4 xl:grid-cols-2">
            <Panel title="Requests">
              <TimeChart kind="bar" data={series} series={[{ key: "llmRequests", label: "Requests", color: "#5aa9f0" }]} />
            </Panel>
            <Panel title="Average latency">
              <TimeChart data={series} series={[{ key: "avgLatency", label: "Avg latency", color: "#e8b04b" }]} format="duration" />
            </Panel>
          </div>
          <div className="grid gap-4 xl:grid-cols-3">
            <Panel title="Models" className="xl:col-span-2" bodyClassName="p-0 overflow-x-auto">
              <table className={tableClass}>
                <thead>
                  <tr>
                    <th className={thClass}>Model</th>
                    <th className={thClass + " text-right"}>Requests</th>
                    <th className={thClass + " text-right"}>Failed</th>
                    <th className={thClass + " text-right"}>Prompt</th>
                    <th className={thClass + " text-right"}>Completion</th>
                    <th className={thClass + " text-right"}>Avg / p95</th>
                    <th className={thClass + " text-right"}>Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {models.map((m) => (
                    <tr key={`${m.provider}-${m.model}`} className={trHover}>
                      <td className={tdClass}>
                        <Link href={`/p/${projectId}/traces?model=${encodeURIComponent(m.model)}`} className="hover:text-signal-strong">{m.model}</Link>
                        <span className="block text-[11px] text-fg-faint">{m.provider ?? "unknown provider"}</span>
                      </td>
                      <td className={tdClass + " tabular text-right"}>{formatNumber(m.requests)}</td>
                      <td className={tdClass + " tabular text-right " + (m.failed ? "text-bad" : "text-fg-muted")}>
                        {formatNumber(m.failed)}
                        {m.rateLimited ? <span className="block text-[11px]">{m.rateLimited} rate limited</span> : null}
                      </td>
                      <td className={tdClass + " tabular text-right text-fg-muted"}>{formatNumber(m.promptTokens, { compact: true })}</td>
                      <td className={tdClass + " tabular text-right text-fg-muted"}>{formatNumber(m.completionTokens, { compact: true })}</td>
                      <td className={tdClass + " tabular text-right"}>
                        {formatDuration(m.avgLatencyMs)}
                        <span className="block text-[11px] text-fg-faint">{formatDuration(m.p95LatencyMs)}</span>
                      </td>
                      <td className={tdClass + " tabular text-right"}>
                        {formatUsd(m.costUsd)}
                        {m.estimated ? <Badge tone="warn" className="ml-1.5">est</Badge> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
            <Panel title="Providers">
              <BarList
                items={providers.map((p) => ({ key: p.provider, label: p.provider, value: p.requests, sub: formatUsd(p.costUsd) }))}
                format={(v) => `${formatNumber(v)} calls`}
                color="#5aa9f0"
              />
            </Panel>
          </div>
        </>
      )}
    </>
  );
}
