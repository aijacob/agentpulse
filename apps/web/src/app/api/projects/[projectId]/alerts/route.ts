import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { ALERT_RULE_TYPES, alertEvents, alertRules } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiProject } from "@/server/authz";
import { handle, json, readJson } from "@/server/http/respond";
import { ruleConfigSchemas, type RuleType } from "@/server/alerts/rules";
import { assertChannelsInProject } from "@/server/alerts/validate";

type Ctx = { params: Promise<{ projectId: string }> };

export const GET = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId);
  const rules = await db.select().from(alertRules).where(eq(alertRules.projectId, ctx.project.id)).orderBy(desc(alertRules.createdAt));
  const events = await db.select().from(alertEvents).where(eq(alertEvents.projectId, ctx.project.id)).orderBy(desc(alertEvents.createdAt)).limit(50);
  return json({ rules, events });
});

const body = z.object({
  name: z.string().trim().min(1).max(120),
  type: z.enum(ALERT_RULE_TYPES),
  config: z.record(z.string(), z.unknown()),
  channelIds: z.array(z.uuid()).max(20).default([]),
  cooldownMinutes: z.number().int().min(1).max(10080).default(60),
  enabled: z.boolean().default(true),
});

export const POST = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId, "manageAlerts");
  const input = await readJson(request, body);
  const config = ruleConfigSchemas[input.type as RuleType].parse(input.config);
  await assertChannelsInProject(ctx.project.id, input.channelIds);
  const [rule] = await db
    .insert(alertRules)
    .values({ projectId: ctx.project.id, name: input.name, type: input.type, config, channelIds: input.channelIds, cooldownMinutes: input.cooldownMinutes, enabled: input.enabled })
    .returning();
  return json({ rule }, { status: 201 });
});
