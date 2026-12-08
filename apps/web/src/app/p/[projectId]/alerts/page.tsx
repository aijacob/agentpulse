import { desc, eq } from "drizzle-orm";
import { alertEvents, alertRules, notificationChannels, notificationDeliveries } from "@agentpulse/database";
import { db } from "@/server/db";
import { can, requireProjectPage } from "@/server/authz";
import { describeRule, RULE_TYPE_LABELS, type RuleType } from "@/server/alerts/rules";

import { Badge, PageHeader, Panel, StatusBadge, tableClass, tdClass, thClass } from "@/components/ui";
import { ChannelRowActions, NewChannelButton, NewRuleButton, RuleRowActions } from "@/components/forms/alert-forms";
import { LocalTime } from "@/components/local-time";

export const metadata = { title: "Alerts" };

export default async function AlertsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const ctx = await requireProjectPage(projectId);
  const [rules, channels, events, deliveries] = await Promise.all([
    db.select().from(alertRules).where(eq(alertRules.projectId, projectId)).orderBy(desc(alertRules.createdAt)),
    db
      .select({ id: notificationChannels.id, name: notificationChannels.name, type: notificationChannels.type, preview: notificationChannels.configPreview, enabled: notificationChannels.enabled })
      .from(notificationChannels)
      .where(eq(notificationChannels.projectId, projectId))
      .orderBy(desc(notificationChannels.createdAt)),
    db
      .select({ id: alertEvents.id, status: alertEvents.status, message: alertEvents.message, createdAt: alertEvents.createdAt, ruleName: alertRules.name })
      .from(alertEvents)
      .innerJoin(alertRules, eq(alertRules.id, alertEvents.ruleId))
      .where(eq(alertEvents.projectId, projectId))
      .orderBy(desc(alertEvents.createdAt))
      .limit(25),
    db
      .select({
        id: notificationDeliveries.id,
        status: notificationDeliveries.status,
        attempts: notificationDeliveries.attempts,
        responseStatus: notificationDeliveries.responseStatus,
        lastError: notificationDeliveries.lastError,
        nextAttemptAt: notificationDeliveries.nextAttemptAt,
        createdAt: notificationDeliveries.createdAt,
        payload: notificationDeliveries.payload,
        channel: notificationChannels.name,
      })
      .from(notificationDeliveries)
      .innerJoin(notificationChannels, eq(notificationChannels.id, notificationDeliveries.channelId))
      .where(eq(notificationDeliveries.projectId, projectId))
      .orderBy(desc(notificationDeliveries.createdAt))
      .limit(30),
  ]);
  const manage = can(ctx.role, "manageAlerts");
  const channelNames = new Map(channels.map((c) => [c.id, c.name]));

  return (
    <>
      <PageHeader
        title="Alerts"
        description="Rules are checked every minute. You are notified when a rule starts firing, again after its cooldown if it keeps firing, and when it resolves."
        actions={manage ? <NewRuleButton projectId={projectId} channels={channels} /> : null}
      />
      <div className="space-y-4">
        <Panel title="Rules" bodyClassName="p-0 overflow-x-auto">
          {rules.length ? (
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>State</th>
                  <th className={thClass}>Rule</th>
                  <th className={thClass}>Notifies</th>
                  <th className={thClass}>Last checked</th>
                  {manage ? <th className={thClass} /> : null}
                </tr>
              </thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id}>
                    <td className={tdClass}>{r.enabled ? <StatusBadge status={r.state === "firing" ? "firing" : "ok"} /> : <Badge>Paused</Badge>}</td>
                    <td className={tdClass}>
                      <div className="text-fg">{r.name}</div>
                      <div className="text-xs text-fg-muted">
                        {RULE_TYPE_LABELS[r.type as RuleType]}: {describeRule(r.type as RuleType, r.config as Record<string, unknown>)}
                      </div>
                    </td>
                    <td className={tdClass + " text-xs text-fg-muted"}>
                      {r.channelIds.length ? r.channelIds.map((id) => channelNames.get(id) ?? "deleted channel").join(", ") : "Nobody (history only)"}
                    </td>
                    <td className={tdClass + " whitespace-nowrap text-xs text-fg-muted"}>{r.lastEvaluatedAt ? <LocalTime iso={r.lastEvaluatedAt.toISOString()} relative /> : "Not yet"}</td>
                    {manage ? (
                      <td className={tdClass}>
                        <RuleRowActions projectId={projectId} ruleId={r.id} enabled={r.enabled} />
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="p-4 text-[13px] text-fg-faint">No rules yet. Start with a failure rate rule on your production agents.</p>
          )}
        </Panel>

        <div className="grid gap-4 xl:grid-cols-2">
          <Panel title="Notification channels" actions={manage ? <NewChannelButton projectId={projectId} /> : null} bodyClassName="p-0">
            {channels.length ? (
              <ul>
                {channels.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 border-b border-line/70 px-4 py-2 last:border-0">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[13px]">
                        <span className="truncate">{c.name}</span>
                        <Badge>{c.type}</Badge>
                        {!c.enabled ? <Badge tone="warn">Disabled</Badge> : null}
                      </div>
                      <div className="truncate text-xs text-fg-faint">{c.preview}</div>
                    </div>
                    {manage ? <ChannelRowActions projectId={projectId} channelId={c.id} enabled={c.enabled} /> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="p-4 text-[13px] text-fg-faint">Add Slack, Discord, a webhook or email to get notified.</p>
            )}
          </Panel>
          <Panel title="Alert history" bodyClassName="p-0">
            {events.length ? (
              <ul>
                {events.map((e) => (
                  <li key={e.id} className="border-b border-line/70 px-4 py-2 last:border-0">
                    <div className="flex items-center justify-between gap-2 text-[13px]">
                      <span className="flex items-center gap-2">
                        <Badge tone={e.status === "triggered" ? "bad" : "ok"}>{e.status === "triggered" ? "Triggered" : "Resolved"}</Badge>
                        {e.ruleName}
                      </span>
                      <span className="text-xs text-fg-faint"><LocalTime iso={e.createdAt.toISOString()} relative /></span>
                    </div>
                    <p className="mt-0.5 text-xs text-fg-muted">{e.message}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="p-4 text-[13px] text-fg-faint">No alerts have fired.</p>
            )}
          </Panel>
        </div>

        <Panel title="Delivery log" description="Failed deliveries are retried after 1, 5, 15, 60 and 240 minutes." bodyClassName="p-0 overflow-x-auto">
          {deliveries.length ? (
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>Status</th>
                  <th className={thClass}>Message</th>
                  <th className={thClass}>Channel</th>
                  <th className={thClass + " text-right"}>Attempts</th>
                  <th className={thClass}>Result</th>
                  <th className={thClass}>Created</th>
                </tr>
              </thead>
              <tbody>
                {deliveries.map((d) => (
                  <tr key={d.id}>
                    <td className={tdClass}>{d.status === "success" ? <StatusBadge status="ok" /> : <StatusBadge status={d.status} />}</td>
                    <td className={tdClass + " max-w-72 truncate"}>{(d.payload as { title?: string }).title}</td>
                    <td className={tdClass + " text-fg-muted"}>{d.channel}</td>
                    <td className={tdClass + " tabular text-right"}>{d.attempts}</td>
                    <td className={tdClass + " max-w-80 text-xs text-fg-muted"}>
                      {d.status === "success"
                        ? `HTTP ${d.responseStatus ?? "OK"}`
                        : d.status === "pending" && d.attempts > 0
                          ? `Retrying $<LocalTime iso={d.nextAttemptAt.toISOString()} relative />: ${d.lastError ?? ""}`
                          : (d.lastError ?? "Queued")}
                    </td>
                    <td className={tdClass + " whitespace-nowrap text-xs text-fg-muted"}><LocalTime iso={d.createdAt.toISOString()} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="p-4 text-[13px] text-fg-faint">Nothing sent yet. Use Test on a channel to check it works.</p>
          )}
        </Panel>
      </div>
    </>
  );
}
