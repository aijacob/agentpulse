import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { apiKeys, users } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiProject } from "@/server/authz";
import { generateApiKey } from "@/server/apikeys";
import { handle, json, readJson } from "@/server/http/respond";
import { clientIp } from "@/server/http/guard";
import { audit } from "@/server/audit";

type Ctx = { params: Promise<{ projectId: string }> };

export const GET = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId, "manageKeys");
  const rows = await db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      prefix: apiKeys.prefix,
      createdAt: apiKeys.createdAt,
      lastUsedAt: apiKeys.lastUsedAt,
      expiresAt: apiKeys.expiresAt,
      revokedAt: apiKeys.revokedAt,
      createdBy: users.name,
    })
    .from(apiKeys)
    .leftJoin(users, eq(users.id, apiKeys.createdBy))
    .where(eq(apiKeys.projectId, ctx.project.id))
    .orderBy(desc(apiKeys.createdAt));
  return json({ keys: rows });
});

const body = z.object({
  name: z.string().trim().min(1).max(100),
  expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
});

/** Creates a key. The raw key is returned exactly once and never stored. */
export const POST = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId, "manageKeys");
  const input = await readJson(request, body);
  const generated = generateApiKey();
  const [row] = await db
    .insert(apiKeys)
    .values({
      projectId: ctx.project.id,
      name: input.name,
      prefix: generated.prefix,
      keyHash: generated.hash,
      createdBy: ctx.user.id,
      expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null,
    })
    .returning({ id: apiKeys.id, name: apiKeys.name, prefix: apiKeys.prefix, expiresAt: apiKeys.expiresAt });
  await audit({ orgId: ctx.project.orgId, projectId: ctx.project.id, actorUserId: ctx.user.id, action: "api_key.created", target: generated.prefix, ip: clientIp(request) });
  return json({ key: generated.key, apiKey: row }, { status: 201 });
});
