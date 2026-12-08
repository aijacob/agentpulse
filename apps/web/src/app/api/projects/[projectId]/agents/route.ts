import { z } from "zod";
import { agents } from "@agentpulse/database";
import { environmentSchema } from "@agentpulse/shared";
import { db } from "@/server/db";
import { apiProject } from "@/server/authz";
import { listAgents } from "@/server/queries/entities";
import { badRequest, handle, json, readJson } from "@/server/http/respond";
import { resolveRange } from "@agentpulse/shared";

type Ctx = { params: Promise<{ projectId: string }> };

export const GET = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId);
  const url = new URL(request.url);
  const range = resolveRange({ range: url.searchParams.get("range"), from: url.searchParams.get("from"), to: url.searchParams.get("to") });
  const items = await listAgents(ctx.project.id, range, {
    q: url.searchParams.get("q") ?? undefined,
    environment: url.searchParams.get("environment") ?? undefined,
    status: url.searchParams.get("status") ?? undefined,
  });
  return json({ agents: items });
});

const body = z.object({
  name: z.string().trim().min(1).max(200),
  environment: environmentSchema,
  description: z.string().trim().max(2000).optional(),
  framework: z.string().trim().max(64).optional(),
  model: z.string().trim().max(128).optional(),
});

/** Registers an agent before it sends data, so it can be documented and alerted on. */
export const POST = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId, "manageAgents");
  const input = await readJson(request, body);
  const rows = await db
    .insert(agents)
    .values({ projectId: ctx.project.id, ...input, registeredManually: true })
    .onConflictDoNothing()
    .returning({ id: agents.id });
  if (!rows[0]) throw badRequest(`An agent named "${input.name}" already exists in ${input.environment}.`);
  return json({ id: rows[0].id }, { status: 201 });
});
