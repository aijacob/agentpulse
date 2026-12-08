import Link from "next/link";
import { tz } from "@/server/sqltime";
import { and, eq } from "drizzle-orm";
import { alertRules } from "@agentpulse/database";
import { db, rawSql } from "@/server/db";
import { can, requireProjectPage } from "@/server/authz";
import { costByAgent, costByUser, dailyCost, modelUsage, mostExpensiveExecutions, overviewMetrics, providerUsage, spendForPeriod } from "@/server/queries/metrics";
import { ruleConfigSchemas } from "@/server/alerts/rules";
import { rangeFrom, type SearchParams } from "@/lib/params";
import { formatNumber, formatUsd } from "@/lib/format";
import { Badge, Notice, PageHeader, Panel, Stat, StatStrip, buttonVariants, tableClass, tdClass, thClass, trHover } from "@/components/ui";
import { TimeRangePicker } from "@/components/controls";
import { TimeChart } from "@/components/charts";
import { BarList } from "@/components/data-views";
import { NewRuleButton } from "@/components/forms/alert-forms";
import { LocalTime } from "@/components/local-time";

export const metadata = { title: "Costs" };

export default async function CostsPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: SearchParams }) {
  const { projectId } = await params;
  const sp = await searchParams;
  const ctx = await requireProjectPage(projectId);
  const range = rangeFrom(sp);
  const dayFrom = new Date(Math.min(range.from.getTime(), range.to.getTime() - 6 * 86_400_000));
  const [metrics, daily, byAgent, byModel, byProvider, byUser, expensive, today, month, budgetRules, [unpriced]] = await Promise.all([
    overviewMetrics(projectId, range),
    dailyCost(projectId, dayFrom, range.to),
    costByAgent(projectId, range),
    modelUsage(projectId, range),
    providerUsage(projectId, range),
    costByUser(projectId, range),
    mostExpensiveExecutions(projectId, range),
    spendForPeriod(projectId, "daily"),
    spendForPeriod(projectId, "monthly"),
    db.select().from(alertRules).where(and(eq(alertRules.projectId, projectId), eq(alertRules.type, "budget"))),
    rawSql()`select count(*)::int as n, count(distinct model)::int as models from spans
      where project_id = ${projectId} and type = 'llm' and cost_source = 'none' and total_tokens > 0
        and started_at >= ${tz(range.from)}::timestamptz and started_at < ${tz(range.to)}::timestamptz`,
  ]);
  const budgets = await Promise.all(
    budgetRules.map(async (rule) => {
      const config = ruleConfigSchemas.budget.parse(rule.config);
      const spend = await spendForPeriod(projectId, config.period, config.agentId);
      return { rule, config, spend: spend.costUsd, pct: spend.costUsd / config.amountUsd };
    }),
  );
  const base = `/p/${projectId}`;

  return (
    <>
      <PageHeader
        title="Costs"
        description="Reported costs come from providers or your SDK. Estimated costs are calculated from the model prices you configure, so they are only as current as those prices."
        actions={
          <>
            <TimeRangePicker />
            <Link href={`${base}/settings#pricing`} className={buttonVariants()}>Model prices</Link>
          </>
        }
      />

      {unpriced && Number(unpriced.n) > 0 ? (
        <div className="mb-4">
          <Notice tone="warn">
            {formatNumber(Number(unpriced.n))} LLM calls across {unpriced.models} model{unpriced.models === 1 ? "" : "s"} have token usage but no cost.{" "}
            <Link href={`${base}/settings#pricing`} className="underline">Add model prices</Link> to estimate them. Existing data is recalculated when you save.
          </Notice>
        </div>
      ) : null}

      <StatStrip className="mb-4 grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Spend in range" value={formatUsd(metrics.costUsd)} />
        <Stat label="Reported" value={formatUsd(metrics.costProviderUsd)} />
        <Stat label="Estimated" value={formatUsd(metrics.costEstimatedUsd)} />
        <Stat label="Per execution" value={formatUsd(metrics.executions ? metrics.costUsd / metrics.executions : null)} />
        <Stat label="Today (UTC)" value={formatUsd(today.costUsd)} />
        <Stat label="Month to date (UTC)" value={formatUsd(month.costUsd)} />
      </StatStrip>

      <div className="mb-4 grid gap-4 xl:grid-cols-3">
        <Panel title="Daily spend" description="UTC days, split by cost source" className="xl:col-span-2">
          <TimeChart
            kind="bar"
            stacked
            format="usd"
            data={daily.map((d) => ({ t: `${d.day}T00:00:00.000Z`, provider: d.provider, estimated: d.estimated }))}
            series={[
              { key: "provider", label: "Reported", color: "#3fb68b" },
              { key: "estimated", label: "Estimated", color: "#e8b04b" },
            ]}
          />
        </Panel>
        <Panel
          title="Budgets"
          description="Alerts fire when spend crosses the threshold."
          actions={can(ctx.role, "manageAlerts") ? <NewRuleButton projectId={projectId} presetType="budget" label="Add budget" compact /> : null}
        >
          {budgets.length ? (
            <ul className="space-y-3">
              {budgets.map(({ rule, config, spend, pct }) => (
                <li key={rule.id}>
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-[13px]">
                    <span className="truncate">{rule.name}</span>
                    <span className="tabular shrink-0 text-fg-muted">
                      {formatUsd(spend)} / {formatUsd(config.amountUsd)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-raised">
                    <div
                      className="h-1.5 rounded-full"
                      style={{ width: `${Math.min(100, pct * 100)}%`, background: pct >= config.thresholdPct / 100 ? "var(--color-bad)" : pct >= 0.8 ? "var(--color-warn)" : "var(--color-ok)" }}
                    />
                  </div>
                  <div className="mt-1 text-[11px] text-fg-faint">
                    {config.period === "daily" ? "Daily" : "Monthly"} budget, alerts at {config.thresholdPct}%{rule.enabled ? "" : " (paused)"}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-fg-faint">No budgets yet. Add a daily or monthly budget, for the project or one agent.</p>
          )}
        </Panel>
      </div>

      <div className="mb-4 grid gap-4 xl:grid-cols-3">
        <Panel title="By agent" className="xl:col-span-2" bodyClassName="p-0 overflow-x-auto">
          {byAgent.length ? (
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>Agent</th>
                  <th className={thClass + " text-right"}>Executions</th>
                  <th className={thClass + " text-right"}>Tokens</th>
                  <th className={thClass + " text-right"}>Per execution</th>
                  <th className={thClass + " text-right"}>Total</th>
                </tr>
              </thead>
              <tbody>
                {byAgent.map((a) => (
                  <tr key={a.agentId} className={trHover}>
                    <td className={tdClass}>
                      <Link href={`${base}/agents/${a.agentId}`} className="hover:text-signal-strong">{a.name}</Link>
                      <span className="ml-1.5 text-[11px] text-fg-faint">{a.environment}</span>
                    </td>
                    <td className={tdClass + " tabular text-right text-fg-muted"}>{formatNumber(a.executions)}</td>
                    <td className={tdClass + " tabular text-right text-fg-muted"}>{formatNumber(a.tokens, { compact: true })}</td>
                    <td className={tdClass + " tabular text-right"}>{formatUsd(a.perExecution)}</td>
                    <td className={tdClass + " tabular text-right"}>
                      {formatUsd(a.costUsd)}
                      {a.estimated ? <Badge tone="warn" className="ml-1.5">est</Badge> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="p-4 text-[13px] text-fg-faint">No spend in this range.</p>
          )}
        </Panel>
        <Panel title="By model">
          <BarList items={byModel.filter((m) => m.costUsd > 0).map((m) => ({ key: m.model, label: m.model, value: m.costUsd }))} format={formatUsd} color="#3fb68b" empty="No priced model calls." />
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="By provider">
          <BarList items={byProvider.filter((p) => p.costUsd > 0).map((p) => ({ key: p.provider, label: p.provider, value: p.costUsd }))} format={formatUsd} color="#3fb68b" empty="No priced provider calls." />
        </Panel>
        <Panel title="Top end users" description="From the userId you attach to traces">
          <BarList items={byUser.map((u) => ({ key: u.userId, label: u.userId, value: u.costUsd, sub: `${u.executions} runs` }))} format={formatUsd} color="#8b7bff" empty="No traces carry a userId yet." />
        </Panel>
        <Panel title="Most expensive executions" bodyClassName="p-0">
          {expensive.length ? (
            <ul>
              {expensive.map((e) => (
                <li key={e.id} className="border-b border-line/70 last:border-0">
                  <Link href={`${base}/traces/${encodeURIComponent(e.id)}`} className="flex items-center justify-between gap-3 px-4 py-2 text-[13px] hover:bg-raised/60">
                    <span className="min-w-0">
                      <span className="block truncate">{e.name ?? e.id}</span>
                      <span className="block truncate text-[11px] text-fg-faint">{e.agent ?? "No agent"}, <LocalTime iso={e.startedAt} relative /></span>
                    </span>
                    <span className="tabular shrink-0">{formatUsd(e.costUsd)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="p-4 text-[13px] text-fg-faint">Nothing with a cost in this range.</p>
          )}
        </Panel>
      </div>
    </>
  );
}
