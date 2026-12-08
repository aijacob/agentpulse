import { z } from "zod";
import { asc, eq } from "drizzle-orm";
import { modelPrices } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiProject } from "@/server/authz";
import { handle, json, readJson } from "@/server/http/respond";
import { recalculateEstimatedCosts } from "@/server/costs";
import { audit } from "@/server/audit";

type Ctx = { params: Promise<{ projectId: string }> };

export const GET = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId);
  const prices = await db.select().from(modelPrices).where(eq(modelPrices.projectId, ctx.project.id)).orderBy(asc(modelPrices.modelPattern));
  return json({ prices });
});

const body = z.object({
  modelPattern: z
    .string()
    .trim()
    .min(1)
    .max(128)
    .regex(/^[^*]+\*?$/, "Use an exact model name, or a prefix followed by a single * at the end"),
  provider: z.string().trim().max(64).optional(),
  inputPerMTok: z.number().min(0).max(100000),
  outputPerMTok: z.number().min(0).max(100000),
});

/** Creates or updates a price, then recalculates estimated costs. */
export const POST = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId, "managePricing");
  const input = await readJson(request, body);
  await db
    .insert(modelPrices)
    .values({ projectId: ctx.project.id, ...input, provider: input.provider || null })
    .onConflictDoUpdate({
      target: [modelPrices.projectId, modelPrices.modelPattern],
      set: { inputPerMTok: input.inputPerMTok, outputPerMTok: input.outputPerMTok, provider: input.provider || null },
    });
  const updated = await recalculateEstimatedCosts(ctx.project.id);
  await audit({ orgId: ctx.project.orgId, projectId: ctx.project.id, actorUserId: ctx.user.id, action: "pricing.updated", target: input.modelPattern });
  return json({ ok: true, recalculatedSpans: updated });
});
