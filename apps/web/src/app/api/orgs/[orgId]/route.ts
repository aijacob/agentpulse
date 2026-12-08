import { z } from "zod";
import { eq } from "drizzle-orm";
import { organizations } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiOrgRole } from "@/server/authz";
import { handle, json, readJson } from "@/server/http/respond";
import { audit } from "@/server/audit";

type Ctx = { params: Promise<{ orgId: string }> };

export const PATCH = handle(async (request: Request, { params }: Ctx) => {
  const { orgId } = await params;
  const { user } = await apiOrgRole(request, orgId, "admin");
  const input = await readJson(request, z.object({ name: z.string().trim().min(1).max(100) }));
  await db.update(organizations).set({ name: input.name }).where(eq(organizations.id, orgId));
  await audit({ orgId, actorUserId: user.id, action: "org.renamed", target: input.name });
  return json({ ok: true });
});
