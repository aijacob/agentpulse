import { requireProjectPage } from "@/server/authz";
import { agentFacets } from "@/server/queries/entities";
import { PageHeader } from "@/components/ui";
import { LiveFeed } from "@/components/live-feed";

export const metadata = { title: "Live activity" };

export default async function LivePage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  await requireProjectPage(projectId);
  const facets = await agentFacets(projectId);
  return (
    <>
      <PageHeader title="Live activity" description="Executions, model calls, tool calls and failures as they arrive. Payloads are never streamed here; open a trace to see them." />
      <LiveFeed projectId={projectId} agents={[...new Set(facets.agents.map((a) => a.name))]} environments={facets.environments} />
    </>
  );
}
