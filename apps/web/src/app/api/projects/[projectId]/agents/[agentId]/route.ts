import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { agents } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiProject } from "@/server/authz";
import { getAgent } from "@/server/queries/entities";
import { handle, json, notFound, readJson } from "@/server/http/respond";

type Ctx = { params: Promise<{ projectId: string; agentId: string }> };

export const GET = handle(async (request: Request, { params }: Ctx) => {
  const { projectId, agentId } = await params;
  const ctx = await apiProject(request, projectId);
  const agent = await getAgent(ctx.project.id, agentId);
  if (!agent) throw notFound("Agent not found");
  return json({ agent });
});

const body = z.object({
  description: z.string().trim().max(2000).nullable().optional(),
  framework: z.string().trim().max(64).nullable().optional(),
  model: z.string().trim().max(128).nullable().optional(),
  status: z.enum(["active", "archived"]).optional(),
});

export const PATCH = handle(async (request: Request, { params }: Ctx) => {
  const { projectId, agentId } = await params;
  const ctx = await apiProject(request, projectId, "manageAgents");
  if (!/^[0-9a-f-]{36}$/i.test(agentId)) throw notFound("Agent not found");
  const input = await readJson(request, body);
  const rows = await db
    .update(agents)
    .set(input)
    .where(and(eq(agents.id, agentId), eq(agents.projectId, ctx.project.id)))
    .returning({ id: agents.id });
  if (!rows[0]) throw notFound("Agent not found");
  return json({ ok: true });
});
