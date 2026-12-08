import "server-only";
import { rawSql } from "./db";
import { invalidateIngestSettings } from "./ingest/settings-cache";

/**
 * Recalculates estimated costs for a project after its model prices change.
 * Provider-reported costs are never touched. Uses the same matching rules as
 * ingestion: an exact model name wins, otherwise the longest `prefix*` pattern.
 */
export async function recalculateEstimatedCosts(projectId: string): Promise<number> {
  invalidateIngestSettings(projectId);
  const q = rawSql();
  return q.begin(async (tx) => {
    await tx`
      update spans set cost_usd = null, cost_source = 'none'
      where project_id = ${projectId} and cost_source = 'estimated'`;
    const updated = await tx`
      update spans s set
        cost_usd = round(((coalesce(s.prompt_tokens, 0) * p.input_per_mtok + coalesce(s.completion_tokens, 0) * p.output_per_mtok) / 1000000)::numeric, 8),
        cost_source = 'estimated'
      from (
        select s2.trace_id, s2.id, best.input_per_mtok, best.output_per_mtok
        from spans s2
        cross join lateral (
          select mp.input_per_mtok, mp.output_per_mtok
          from model_prices mp
          where mp.project_id = s2.project_id
            and (lower(mp.model_pattern) = lower(s2.model)
              or (right(mp.model_pattern, 1) = '*' and starts_with(lower(s2.model), lower(left(mp.model_pattern, -1)))))
          order by (lower(mp.model_pattern) = lower(s2.model)) desc, length(mp.model_pattern) desc
          limit 1
        ) best
        where s2.project_id = ${projectId} and s2.cost_source = 'none' and s2.model is not null
          and (s2.prompt_tokens is not null or s2.completion_tokens is not null)
      ) p
      where s.project_id = ${projectId} and s.trace_id = p.trace_id and s.id = p.id`;
    await tx`
      update traces t set
        cost_usd = coalesce(c.cost, 0),
        cost_estimated = coalesce(c.estimated, false)
      from (
        select trace_id, sum(cost_usd) as cost, bool_or(cost_source = 'estimated') as estimated
        from spans where project_id = ${projectId} group by trace_id
      ) c
      where t.project_id = ${projectId} and t.id = c.trace_id`;
    return updated.count;
  });
}
