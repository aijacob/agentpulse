import Link from "next/link";
import { requireProjectPage } from "@/server/authz";
import { agentFacets, listTraces } from "@/server/queries/entities";
import { rawSql } from "@/server/db";
import { rangeFrom, str, uuidParam, type SearchParams } from "@/lib/params";
import { formatDuration, formatNumber, formatUsd, shortId } from "@/lib/format";
import { Badge, EmptyState, PageHeader, Panel, StatusBadge, buttonVariants, tableClass, tdClass, thClass, trHover } from "@/components/ui";
import { ParamSearch, ParamSelect, TimeRangePicker } from "@/components/controls";
import { LocalTime } from "@/components/local-time";

export const metadata = { title: "Traces" };

export default async function TracesPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: SearchParams }) {
  const { projectId } = await params;
  const sp = await searchParams;
  await requireProjectPage(projectId);
  const range = rangeFrom(sp);
  const minDuration = Number(str(sp.minDuration) ?? "") || null;
  const [result, facets, models] = await Promise.all([
    listTraces(projectId, range, {
      status: str(sp.status),
      agentId: uuidParam(sp.agent),
      environment: str(sp.env),
      q: str(sp.q),
      model: str(sp.model),
      minDurationMs: minDuration,
      cursor: str(sp.cursor),
    }),
    agentFacets(projectId),
    rawSql()`select distinct model from spans where project_id = ${projectId} and model is not null order by 1 limit 100`,
  ]);
  const base = `/p/${projectId}`;
  const keep = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (typeof v === "string" && k !== "cursor") keep.set(k, v);
  const nextHref = result.nextCursor ? `${base}/traces?${new URLSearchParams({ ...Object.fromEntries(keep), cursor: result.nextCursor })}` : null;

  return (
    <>
      <PageHeader title="Traces" description="Every agent execution, newest first. Open one to see its full span timeline." actions={<TimeRangePicker />} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <ParamSearch placeholder="Search name, trace ID, agent, session" />
        <ParamSelect
          name="status"
          placeholder="Any status"
          options={[
            { value: "success", label: "Success" },
            { value: "error", label: "Error" },
            { value: "running", label: "Running" },
          ]}
        />
        <ParamSelect name="agent" placeholder="All agents" options={facets.agents.map((a) => ({ value: a.id, label: `${a.name} (${a.environment})` }))} />
        <ParamSelect name="env" placeholder="All environments" options={facets.environments.map((e) => ({ value: e, label: e }))} />
        <ParamSelect name="model" placeholder="Any model" options={models.map((m) => ({ value: m.model as string, label: m.model as string }))} />
        <ParamSelect
          name="minDuration"
          placeholder="Any duration"
          options={[
            { value: "1000", label: "Slower than 1 s" },
            { value: "5000", label: "Slower than 5 s" },
            { value: "30000", label: "Slower than 30 s" },
          ]}
        />
      </div>
      {result.items.length ? (
        <Panel bodyClassName="p-0 overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={thClass}>Status</th>
                <th className={thClass}>Execution</th>
                <th className={thClass}>Agent</th>
                <th className={thClass}>Started</th>
                <th className={thClass + " text-right"}>Duration</th>
                <th className={thClass + " text-right"}>LLM calls</th>
                <th className={thClass + " text-right"}>Tokens</th>
                <th className={thClass + " text-right"}>Cost</th>
              </tr>
            </thead>
            <tbody>
              {result.items.map((t) => {
                const href = `${base}/traces/${encodeURIComponent(t.id)}`;
                return (
                  <tr key={t.id} className={trHover}>
                    <td className={tdClass}>
                      <StatusBadge status={t.status} />
                    </td>
                    <td className={tdClass + " max-w-72"}>
                      <Link href={href} className="block truncate text-fg hover:text-signal-strong">
                        {t.name ?? "Untitled"}
                      </Link>
                      <span className="font-mono text-[11px] text-fg-faint">{shortId(t.id, 12)}</span>
                    </td>
                    <td className={tdClass}>
                      <span className="text-fg-muted">{t.agentName ?? "Unassigned"}</span>
                      {t.environment ? <span className="ml-1.5 text-[11px] text-fg-faint">{t.environment}</span> : null}
                    </td>
                    <td className={tdClass + " tabular whitespace-nowrap text-fg-muted"}><LocalTime iso={t.startedAt} /></td>
                    <td className={tdClass + " tabular text-right"}>{formatDuration(t.durationMs)}</td>
                    <td className={tdClass + " tabular text-right text-fg-muted"}>{t.llmCalls}</td>
                    <td className={tdClass + " tabular text-right text-fg-muted"}>{formatNumber(t.totalTokens)}</td>
                    <td className={tdClass + " tabular text-right"}>
                      {formatUsd(t.costUsd)}
                      {t.costEstimated ? <Badge tone="warn" className="ml-1.5" title="Includes estimated cost">est</Badge> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="flex items-center justify-between px-4 py-2.5 text-xs text-fg-muted">
            <span>{result.items.length} shown</span>
            <div className="flex gap-2">
              {str(sp.cursor) ? (
                <Link href={`${base}/traces?${keep.toString()}`} className={buttonVariants({ size: "sm" })}>Back to newest</Link>
              ) : null}
              {nextHref ? <Link href={nextHref} className={buttonVariants({ size: "sm" })}>Older traces</Link> : null}
            </div>
          </div>
        </Panel>
      ) : (
        <EmptyState title="No traces match">
          Nothing was recorded in this range with these filters. Widen the time range or clear the filters.
        </EmptyState>
      )}
    </>
  );
}
