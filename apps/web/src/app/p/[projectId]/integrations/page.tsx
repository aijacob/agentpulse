import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { ingestionSources } from "@agentpulse/database";
import { db } from "@/server/db";
import { requireProjectPage } from "@/server/authz";
import { publicOrigin } from "@/server/origin";
import { snippets } from "@/lib/snippets";
import { formatNumber } from "@/lib/format";
import { Badge, PageHeader, Panel, tableClass, tdClass, thClass } from "@/components/ui";
import { CodeBlock } from "@/components/controls";
import { LocalTime } from "@/components/local-time";

export const metadata = { title: "Integrations" };

const CATALOG: { name: string; language: string; status: "available" | "planned"; how: string }[] = [
  { name: "TypeScript SDK", language: "TypeScript", status: "available", how: "@aijacob/agentpulse" },
  { name: "Python SDK", language: "Python", status: "available", how: "agentpulse" },
  { name: "OpenAI SDK", language: "TypeScript, Python", status: "available", how: "observeOpenAI / observe_openai" },
  { name: "Anthropic SDK", language: "TypeScript, Python", status: "available", how: "observeAnthropic / observe_anthropic" },
  { name: "OpenAI-compatible APIs", language: "TypeScript, Python", status: "available", how: "OpenAI wrapper with a custom baseURL" },
  { name: "LangChain", language: "Python", status: "available", how: "AgentPulseCallbackHandler" },
  { name: "OpenTelemetry (OTLP/HTTP JSON)", language: "Any", status: "available", how: "/api/v1/otlp/v1/traces" },
  { name: "HTTP ingestion API", language: "Any", status: "available", how: "/api/v1/ingest" },
  { name: "Google Gemini", language: "Any", status: "available", how: "Manual llm spans, or OTel GenAI instrumentation" },
  { name: "LangGraph", language: "Python", status: "available", how: "AgentPulseCallbackHandler (graph nodes become spans)" },
  { name: "CrewAI", language: "Python", status: "planned", how: "Native integration" },
  { name: "AutoGen", language: "Python", status: "planned", how: "Native integration" },
];

export default async function IntegrationsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  await requireProjectPage(projectId);
  const [sources, origin] = await Promise.all([
    db.select().from(ingestionSources).where(eq(ingestionSources.projectId, projectId)).orderBy(desc(ingestionSources.lastSeenAt)),
    publicOrigin(),
  ]);
  const s = snippets(origin);

  return (
    <>
      <PageHeader
        title="Integrations"
        description="Send data with an SDK, a framework integration, OpenTelemetry or plain HTTP. Every path needs an API key from this project."
        actions={<Link href={`/p/${projectId}/api-keys`} className="text-[13px] text-signal-strong hover:underline">Create an API key</Link>}
      />
      <div className="space-y-4">
        <Panel title="Sending data to this project" bodyClassName="p-0 overflow-x-auto">
          {sources.length ? (
            <table className={tableClass}>
              <thead>
                <tr>
                  <th className={thClass}>Source</th>
                  <th className={thClass}>Kind</th>
                  <th className={thClass}>Version</th>
                  <th className={thClass + " text-right"}>Events</th>
                  <th className={thClass}>Last seen</th>
                </tr>
              </thead>
              <tbody>
                {sources.map((src) => (
                  <tr key={`${src.kind}-${src.sdkName}`}>
                    <td className={tdClass}>{src.sdkName}</td>
                    <td className={tdClass}><Badge>{src.kind}</Badge></td>
                    <td className={tdClass + " text-fg-muted"}>{src.sdkVersion ?? "—"}</td>
                    <td className={tdClass + " tabular text-right"}>{formatNumber(src.eventCount)}</td>
                    <td className={tdClass + " text-fg-muted"}><LocalTime iso={src.lastSeenAt.toISOString()} relative /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="p-4 text-[13px] text-fg-faint">Nothing has sent data yet. Pick an option below.</p>
          )}
        </Panel>

        <Panel title="Available integrations" bodyClassName="p-0 overflow-x-auto">
          <table className={tableClass}>
            <thead>
              <tr>
                <th className={thClass}>Integration</th>
                <th className={thClass}>Language</th>
                <th className={thClass}>How</th>
                <th className={thClass}>Status</th>
              </tr>
            </thead>
            <tbody>
              {CATALOG.map((c) => (
                <tr key={c.name}>
                  <td className={tdClass}>{c.name}</td>
                  <td className={tdClass + " text-fg-muted"}>{c.language}</td>
                  <td className={tdClass}><code className="font-mono text-xs text-fg-muted">{c.how}</code></td>
                  <td className={tdClass}>{c.status === "available" ? <Badge tone="ok">Available</Badge> : <Badge>Planned</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <div className="grid gap-4 xl:grid-cols-2">
          <Panel title="TypeScript" description={<span className="break-words">{s.tsInstall}</span>}>
            <CodeBlock code={s.ts} language="TypeScript" />
          </Panel>
          <Panel title="Python" description={<span className="break-words">{s.pyInstall}</span>}>
            <CodeBlock code={s.py} language="Python" />
          </Panel>
          <Panel title="OpenAI (TypeScript)">
            <CodeBlock code={s.tsOpenAI} language="TypeScript" />
          </Panel>
          <Panel title="OpenAI, Anthropic and LangChain (Python)">
            <div className="space-y-3">
              <CodeBlock code={s.pyOpenAI} language="Python" />
              <CodeBlock code={s.pyLangChain} language="Python" />
            </div>
          </Panel>
          <Panel title="OpenTelemetry" description="Spans using the GenAI semantic conventions (gen_ai.*) become LLM, tool and agent spans. Protobuf is not supported yet; use http/json.">
            <CodeBlock code={s.otel} language="Environment" />
          </Panel>
          <Panel title="HTTP API" description="The same endpoint the SDKs use. Events are idempotent upserts keyed by ID.">
            <CodeBlock code={s.curl} language="Shell" />
          </Panel>
        </div>
      </div>
    </>
  );
}
