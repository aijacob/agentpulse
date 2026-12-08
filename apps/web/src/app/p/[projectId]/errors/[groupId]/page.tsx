import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { can, requireProjectPage } from "@/server/authz";
import { getErrorGroup } from "@/server/queries/entities";
import { formatNumber } from "@/lib/format";
import { Badge, Panel, Stat, StatStrip, StatusBadge, tableClass, tdClass, thClass, trHover } from "@/components/ui";
import { TimeChart } from "@/components/charts";
import { ErrorStatusActions } from "@/components/forms/error-actions";
import { LocalTime } from "@/components/local-time";

export const metadata = { title: "Error" };

function lastThirtyDays(daily: { day: string; count: number }[]) {
  const byDay = new Map(daily.map((d) => [d.day, d.count]));
  const days: { t: string; count: number }[] = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    days.push({ t: `${d}T00:00:00.000Z`, count: byDay.get(d) ?? 0 });
  }
  return days;
}

export default async function ErrorGroupPage({ params }: { params: Promise<{ projectId: string; groupId: string }> }) {
  const { projectId, groupId } = await params;
  const ctx = await requireProjectPage(projectId);
  const group = await getErrorGroup(projectId, groupId);
  if (!group) notFound();
  const base = `/p/${projectId}`;
  const days = lastThirtyDays(group.daily);

  return (
    <>
      <Link href={`${base}/errors`} className="mb-3 inline-flex items-center gap-1 text-xs text-fg-muted hover:text-fg">
        <ArrowLeft className="size-3.5" /> Errors
      </Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-3xl">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight text-bad">{group.type}</h1>
            <StatusBadge status={group.status} />
            <Badge>{group.category.replace(/_/g, " ")}</Badge>
          </div>
          <p className="mt-1 break-words text-[13px] text-fg">{group.message}</p>
        </div>
        {can(ctx.role, "manageAlerts") ? <ErrorStatusActions projectId={projectId} groupId={group.id} status={group.status} /> : null}
      </div>
      <StatStrip className="mb-4 grid-cols-2 md:grid-cols-4">
        <Stat label="Occurrences" value={formatNumber(group.count)} />
        <Stat label="First seen" value={<span className="text-base"><LocalTime iso={group.firstSeenAt} relative /></span>} sub=<LocalTime iso={group.firstSeenAt} /> />
        <Stat label="Last seen" value={<span className="text-base"><LocalTime iso={group.lastSeenAt} relative /></span>} sub=<LocalTime iso={group.lastSeenAt} /> />
        <Stat label="Agent" value={<span className="text-base">{group.agentName ?? "—"}</span>} sub={group.spanName ? `in ${group.spanName}` : undefined} />
      </StatStrip>
      <div className="mb-4 grid gap-4 xl:grid-cols-2">
        <Panel title="Occurrences, last 30 days">
          <TimeChart kind="bar" data={days} series={[{ key: "count", label: "Occurrences", color: "#f0616d" }]} height={160} />
        </Panel>
        <Panel title="Latest stack trace">
          {group.lastStack ? (
            <pre className="max-h-56 overflow-auto rounded-md border border-line bg-ink p-3 font-mono text-[11px] leading-4 text-fg-muted">{group.lastStack}</pre>
          ) : (
            <p className="text-[13px] text-fg-faint">No stack trace was captured. The SDKs send one automatically when an exception is recorded.</p>
          )}
        </Panel>
      </div>
      <Panel title="Recent occurrences" description="Open a trace to see what happened before the failure." bodyClassName="p-0 overflow-x-auto">
        <table className={tableClass}>
          <thead>
            <tr>
              <th className={thClass}>When</th>
              <th className={thClass}>Span</th>
              <th className={thClass}>Agent</th>
              <th className={thClass}>Message</th>
            </tr>
          </thead>
          <tbody>
            {group.occurrences.map((o) => (
              <tr key={`${o.traceId}-${o.spanId}`} className={trHover}>
                <td className={tdClass + " whitespace-nowrap"}>
                  <Link href={`${base}/traces/${encodeURIComponent(o.traceId)}`} className="hover:text-signal-strong"><LocalTime iso={o.startedAt} /></Link>
                </td>
                <td className={tdClass}>
                  {o.name}
                  {o.model ? <span className="block text-[11px] text-fg-faint">{o.model}</span> : null}
                </td>
                <td className={tdClass + " text-fg-muted"}>{o.agentName ?? "—"}</td>
                <td className={tdClass + " max-w-96 truncate text-fg-muted"}>{o.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </>
  );
}
