import "server-only";
import { eq } from "drizzle-orm";
import { alertEvents, alertRules, projects } from "@agentpulse/database";
import { db } from "../db";
import { env } from "../env";
import { errorMessage, log } from "../log";
import { enqueueDeliveries } from "../notify/deliver";
import { evaluators } from "./evaluators";
import { describeRule, RULE_TYPE_LABELS, type RuleType } from "./rules";

function projectUrl(projectId: string, path: string): string | null {
  const base = env().APP_URL;
  return base ? new URL(`/p/${projectId}/${path}`, base).toString() : null;
}

/**
 * Evaluates every enabled rule. A rule notifies when it starts firing (and
 * again after its cooldown if it is still firing), and once when it resolves.
 */
export async function evaluateAlerts(now = new Date()): Promise<number> {
  const rules = await db
    .select({ rule: alertRules, projectName: projects.name })
    .from(alertRules)
    .innerJoin(projects, eq(projects.id, alertRules.projectId))
    .where(eq(alertRules.enabled, true));

  for (const { rule, projectName } of rules) {
    try {
      const result = await evaluators[rule.type as RuleType](rule.projectId, rule.config as Record<string, unknown>, now);
      const cooledDown = !rule.lastTriggeredAt || now.getTime() - rule.lastTriggeredAt.getTime() >= rule.cooldownMinutes * 60_000;
      const startFiring = result.firing && (rule.state === "ok" || cooledDown);
      const resolve = !result.firing && rule.state === "firing";
      const patch: Partial<typeof alertRules.$inferInsert> = { lastValue: result.value, lastEvaluatedAt: now };

      if (startFiring || resolve) {
        const status = startFiring ? "triggered" : "resolved";
        const [event] = await db
          .insert(alertEvents)
          .values({ projectId: rule.projectId, ruleId: rule.id, status, value: result.value, message: result.message })
          .returning({ id: alertEvents.id });
        const label = RULE_TYPE_LABELS[rule.type as RuleType];
        await enqueueDeliveries(rule.projectId, rule.channelIds, event?.id ?? null, {
          event: startFiring ? "alert.triggered" : "alert.resolved",
          title: `${startFiring ? "Alert" : "Resolved"}: ${rule.name}`,
          text: `${result.message}\nRule: ${describeRule(rule.type as RuleType, rule.config as Record<string, unknown>)} (${label}).`,
          project: { id: rule.projectId, name: projectName },
          rule: { id: rule.id, name: rule.name, type: rule.type },
          value: result.value,
          url: projectUrl(rule.projectId, "alerts"),
          timestamp: now.toISOString(),
        });
        patch.state = startFiring ? "firing" : "ok";
        if (startFiring) patch.lastTriggeredAt = now;
      }
      await db.update(alertRules).set(patch).where(eq(alertRules.id, rule.id));
    } catch (error) {
      log.error("Alert evaluation failed", { ruleId: rule.id, error: errorMessage(error) });
    }
  }
  return rules.length;
}
