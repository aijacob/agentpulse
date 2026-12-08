import { resolveRange } from "@agentpulse/shared";
import { apiProject } from "@/server/authz";
import { agentRankings, errorDistribution, modelUsage, overviewMetrics, timeSeries } from "@/server/queries/metrics";
import { handle, json } from "@/server/http/respond";

type Ctx = { params: Promise<{ projectId: string }> };

/** Overview metrics for a time range, as used by the dashboard. */
export const GET = handle(async (request: Request, { params }: Ctx) => {
  const ctx = await apiProject(request, (await params).projectId);
  const sp = new URL(request.url).searchParams;
  const range = resolveRange({ range: sp.get("range"), from: sp.get("from"), to: sp.get("to") });
  const filters = { agentId: sp.get("agent"), environment: sp.get("env") };
  const [metrics, series, agents, models, errors] = await Promise.all([
    overviewMetrics(ctx.project.id, range, filters),
    timeSeries(ctx.project.id, range, filters),
    agentRankings(ctx.project.id, range, filters),
    modelUsage(ctx.project.id, range, filters),
    errorDistribution(ctx.project.id, range, filters),
  ]);
  return json({ range: { from: range.from, to: range.to, bucket: range.bucketLabel }, metrics, series, agents, models, errors });
});
