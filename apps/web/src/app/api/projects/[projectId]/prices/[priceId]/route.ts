import { and, eq } from "drizzle-orm";
import { modelPrices } from "@agentpulse/database";
import { db } from "@/server/db";
import { apiProject } from "@/server/authz";
import { handle, json, notFound } from "@/server/http/respond";
import { recalculateEstimatedCosts } from "@/server/costs";

type Ctx = { params: Promise<{ projectId: string; priceId: string }> };

export const DELETE = handle(async (request: Request, { params }: Ctx) => {
  const { projectId, priceId } = await params;
  const ctx = await apiProject(request, projectId, "managePricing");
  if (!/^[0-9a-f-]{36}$/i.test(priceId)) throw notFound();
  const rows = await db.delete(modelPrices).where(and(eq(modelPrices.id, priceId), eq(modelPrices.projectId, ctx.project.id))).returning({ id: modelPrices.id });
  if (!rows[0]) throw notFound("Price not found");
  await recalculateEstimatedCosts(ctx.project.id);
  return json({ ok: true });
});
