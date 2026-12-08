import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { alertRules } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiProject } from "@/server/authz";
import { handle, json, notFound, readJson } from "@/server/http/respond";
import { ruleConfigSchemas, type RuleType } from "@/server/alerts/rules";
import { assertChannelsInProject } from "@/server/alerts/validate";

type Ctx = { params: Promise<{ projectId: string; ruleId: string }> };

const body = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  channelIds: z.array(z.uuid()).max(20).optional(),
  cooldownMinutes: z.number().int().min(1).max(10080).optional(),
  enabled: z.boolean().optional(),
});

async function load(projectId: string, ruleId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(ruleId)) throw notFound();
  const [rule] = await db.select().from(alertRules).where(and(eq(alertRules.id, ruleId), eq(alertRules.projectId, projectId)));
  if (!rule) throw notFound("Alert rule not found");
  return rule;
}

export const PATCH = handle(async (request: Request, { params }: Ctx) => {
  const { projectId, ruleId } = await params;
  const ctx = await apiProject(request, projectId, "manageAlerts");
  const rule = await load(ctx.project.id, ruleId);
  const input = await readJson(request, body);
  const patch: Partial<typeof alertRules.$inferInsert> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.config !== undefined) patch.config = ruleConfigSchemas[rule.type as RuleType].parse(input.config);
  if (input.channelIds !== undefined) {
    await assertChannelsInProject(ctx.project.id, input.channelIds);
    patch.channelIds = input.channelIds;
  }
  if (input.cooldownMinutes !== undefined) patch.cooldownMinutes = input.cooldownMinutes;
  if (input.enabled !== undefined) {
    patch.enabled = input.enabled;
    if (!input.enabled) patch.state = "ok";
  }
  await db.update(alertRules).set(patch).where(eq(alertRules.id, rule.id));
  return json({ ok: true });
});

export const DELETE = handle(async (request: Request, { params }: Ctx) => {
  const { projectId, ruleId } = await params;
  const ctx = await apiProject(request, projectId, "manageAlerts");
  const rule = await load(ctx.project.id, ruleId);
  await db.delete(alertRules).where(eq(alertRules.id, rule.id));
  return json({ ok: true });
});
