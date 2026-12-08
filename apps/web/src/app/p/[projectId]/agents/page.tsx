import Link from "next/link";
import { can, requireProjectPage } from "@/server/authz";
import { agentFacets, listAgents } from "@/server/queries/entities";
import { rangeFrom, str, type SearchParams } from "@/lib/params";
import { formatDuration, formatNumber, formatPercent, formatUsd } from "@/lib/format";
import { Badge, EmptyState, PageHeader, Panel, StatusBadge, tableClass, tdClass, thClass, trHover } from "@/components/ui";
import { ParamSearch, ParamSelect, TimeRangePicker } from "@/components/controls";
import { RegisterAgentButton } from "@/components/forms/agent-forms";
import { LocalTime } from "@/components/local-time";

export const metadata = { title: "Agents" };

export default async function AgentsPage({ params, searchParams }: { params: Promise<{ projectId: string }>; searchParams: SearchParams }) {
  const { projectId } = await params;
  const sp = await searchParams;
  const ctx = await requireProjectPage(projectId);
  const range = rangeFrom(sp);
  const [agents, facets] = await Promise.all([
    listAgents(projectId, range, { q: str(sp.q), environment: str(sp.env), status: str(sp.status), framework: str(sp.framework) }),
    agentFacets(projectId),
  ]);
  const base = `/p/${projectId}`;

  return (
    <>
      <PageHeader
        title="Agents"
        description="Agents register themselves the first time they send a trace. You can also register them ahead of time."
        actions={
          <>
            <TimeRangePicker />
            {can(ctx.role, "manageAgents") ? <RegisterAgentButton projectId={projectId} /> : null}
          </>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <ParamSearch placeholder="Search agents" />
        <ParamSelect name="env" placeholder="All environments" options={facets.environments.map((e) => ({ value: e, label: e }))} />
        <ParamSelect name="framework" placeholder="Any framework" options={facets.frameworks.map((f) => ({ value: f, label: f }))} />
        <ParamSelect
          name="status"
          placeholder="Active"
          options={[
            { value: "archived", label: "Archived" },
            { value: "all", label: "Active and archived" },
          ]}
        />
      </div>
      {agents.length ? (
        <Panel bodyClassName="p-0 overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={thClass}>Agent</th>
                <th className={thClass}>Environment</th>
                <th className={thClass}>Framework / model</th>
                <th className={thClass + " text-right"}>Executions</th>
                <th className={thClass + " text-right"}>Success rate</th>
                <th className={thClass + " text-right"}>Avg latency</th>
                <th className={thClass + " text-right"}>Spend</th>
                <th className={thClass}>Last active</th>
              </tr>
            </thead>
            <tbody>
              {agents.map((a) => (
                <tr key={a.id} className={trHover}>
                  <td className={tdClass + " max-w-80"}>
                    <div className="flex items-center gap-2">
                      <Link href={`${base}/agents/${a.id}`} className="truncate text-fg hover:text-signal-strong">{a.name}</Link>
                      {a.status === "archived" ? <StatusBadge status="archived" /> : null}
                    </div>
                    {a.description ? <p className="truncate text-xs text-fg-faint">{a.description}</p> : null}
                  </td>
                  <td className={tdClass}>
                    <Badge tone={a.environment === "production" ? "signal" : "neutral"}>{a.environment}</Badge>
                  </td>
                  <td className={tdClass + " text-fg-muted"}>
                    {a.framework ?? "—"}
                    {a.model ? <span className="block text-xs text-fg-faint">{a.model}</span> : null}
                  </td>
                  <td className={tdClass + " tabular text-right"}>
                    {formatNumber(a.rangeExecutions)}
                    <span className="block text-[11px] text-fg-faint">{formatNumber(a.totalExecutions)} total</span>
                  </td>
                  <td className={tdClass + " tabular text-right " + (a.successRate !== null && a.successRate < 0.95 ? "text-bad" : "")}>{formatPercent(a.successRate)}</td>
                  <td className={tdClass + " tabular text-right"}>{formatDuration(a.avgLatencyMs)}</td>
                  <td className={tdClass + " tabular text-right"}>{formatUsd(a.costUsd)}</td>
                  <td className={tdClass + " whitespace-nowrap text-fg-muted"}>
                    <LocalTime iso={a.lastActiveAt} relative />
                    <span className="block text-[11px] text-fg-faint">first seen <LocalTime iso={a.firstSeenAt} relative /></span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ) : (
        <EmptyState title="No agents found" action={<Link href={`${base}/integrations`} className="text-[13px] text-signal-strong hover:underline">See how to send your first trace</Link>}>
          Agents appear here automatically when they send their first trace, or when you register one.
        </EmptyState>
      )}
    </>
  );
}
