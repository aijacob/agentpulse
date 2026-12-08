import Link from "next/link";
import { requireProjectPage } from "@/server/authz";
import { agentFacets, listErrorGroups } from "@/server/queries/entities";
import { errorDistribution } from "@/server/queries/metrics";
import { rangeFrom, str, uuidParam, type SearchParams } from "@/lib/params";
import { formatNumber } from "@/lib/format";
import { Badge, EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { ParamSearch, ParamSelect, TimeRangePicker } from "@/components/controls";
import { BarList } from "@/components/data-views";
import { LocalTime } from "@/components/local-time";

export const metadata = { title: "Errors" };

const CATEGORY_LABELS: Record<string, string> = {
  rate_limit: "Rate limit",
  timeout: "Timeout",
  invalid_response: "Invalid response",
  llm_error: "LLM API failure",
  tool_error: "Tool failure",
  exception: "Application exception",
};

export default async function ErrorsPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: SearchParams }) {
  const { projectId } = await params;
  const sp = await searchParams;
  await requireProjectPage(projectId);
  const range = rangeFrom(sp);
  const [groups, distribution, facets] = await Promise.all([
    listErrorGroups(projectId, range, { status: str(sp.status), category: str(sp.category), agentId: uuidParam(sp.agent), q: str(sp.q) }),
    errorDistribution(projectId, range),
    agentFacets(projectId),
  ]);
  const base = `/p/${projectId}`;

  return (
    <>
      <PageHeader
        title="Errors"
        description="Repeated failures are grouped by error type and message, so one bad deploy shows up as one row, not a thousand."
        actions={<TimeRangePicker />}
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <ParamSearch placeholder="Search messages" />
        <ParamSelect
          name="status"
          placeholder="Open and resolved"
          options={[
            { value: "open", label: "Open" },
            { value: "resolved", label: "Resolved" },
            { value: "ignored", label: "Ignored" },
          ]}
        />
        <ParamSelect name="category" placeholder="Any type" options={Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))} />
        <ParamSelect name="agent" placeholder="All agents" options={facets.agents.map((a) => ({ value: a.id, label: `${a.name} (${a.environment})` }))} />
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_300px]">
        {groups.length ? (
          <Panel bodyClassName="p-0">
            <ul>
              {groups.map((g) => (
                <li key={g.id} className="border-b border-line/70 last:border-0">
                  <Link href={`${base}/errors/${g.id}`} className="flex items-start gap-4 px-4 py-3 hover:bg-raised/60">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-[13px]">
                        <span className="font-medium text-bad">{g.type}</span>
                        <Badge>{CATEGORY_LABELS[g.category] ?? g.category}</Badge>
                        <StatusBadge status={g.status} />
                      </div>
                      <p className="mt-1 line-clamp-2 break-words text-[13px] text-fg">{g.message}</p>
                      <p className="mt-1 text-xs text-fg-faint">
                        {g.agentName ?? "Unknown agent"}
                        {g.spanName ? `, in ${g.spanName}` : ""}. First seen <LocalTime iso={g.firstSeenAt} relative />, last seen <LocalTime iso={g.lastSeenAt} relative />.
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="tabular text-base font-semibold">{formatNumber(g.rangeCount)}</div>
                      <div className="text-[11px] text-fg-faint">in range</div>
                      <div className="tabular mt-1 text-[11px] text-fg-muted">{formatNumber(g.count)} total</div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        ) : (
          <EmptyState title="No errors in this range">Nothing failed with these filters. Errors captured by the SDK or OTLP spans with an error status show up here.</EmptyState>
        )}
        <Panel title="By type">
          <BarList items={distribution.map((d) => ({ key: d.category, label: CATEGORY_LABELS[d.category] ?? d.category, value: d.count }))} format={(v) => formatNumber(v)} color="#f0616d" empty="No errors." />
        </Panel>
      </div>
    </>
  );
}
