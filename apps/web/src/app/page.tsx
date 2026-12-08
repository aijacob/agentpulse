import Link from "next/link";
import { headers } from "next/headers";
import { getSessionUser } from "@/server/auth/session";
import { userCount } from "@/server/accounts";
import { Logo, LogoMark } from "@/components/logo";
import { buttonVariants } from "@/components/ui";
import { CodeBlock } from "@/components/controls";

export const metadata = {
  title: { absolute: "AgentPulse | Open-source AI agent and LLM observability" },
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
};

const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "AgentPulse",
  description:
    "Open-source, self-hosted observability platform for AI agents and LLM applications: execution tracing, LLM and tool call monitoring, token and cost tracking, error grouping and alerts.",
  applicationCategory: "DeveloperApplication",
  operatingSystem: "Linux, macOS, Windows (Docker)",
  license: "https://www.apache.org/licenses/LICENSE-2.0",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  codeRepository: "https://github.com/aijacob/agentpulse",
  programmingLanguage: ["TypeScript", "Python"],
  keywords: "AI agent observability, LLM observability, LLM monitoring, agent tracing, OpenTelemetry, LLM cost tracking, self-hosted",
  author: { "@type": "Person", name: "Athul Iyju Jacob", url: "https://www.athuliyjujacob.com", sameAs: ["https://github.com/aijacob"] },
};

/** An illustrative execution, drawn the way the trace view draws real ones. */
const SAMPLE = [
  { name: "support-triage.run", type: "agent", depth: 0, start: 0, dur: 100, meta: "4.82 s" },
  { name: "search_help_center", type: "retrieval", depth: 1, start: 1, dur: 7, meta: "338 ms" },
  { name: "plan", type: "llm", depth: 1, start: 9, dur: 31, meta: "1,912 tok" },
  { name: "lookup_order", type: "tool", depth: 1, start: 41, dur: 5, meta: "241 ms" },
  { name: "respond", type: "llm", depth: 1, start: 47, dur: 42, meta: "429 rate limit", error: true },
  { name: "respond (retry)", type: "llm", depth: 1, start: 90, dur: 9, meta: "$0.0041" },
];

const COLORS: Record<string, string> = {
  agent: "var(--color-span-agent)",
  llm: "var(--color-span-llm)",
  tool: "var(--color-span-tool)",
  retrieval: "var(--color-span-retrieval)",
};

const CAPABILITIES = [
  {
    title: "Execution traces",
    body: "Every run as a timeline of agent steps, model calls, tool calls and retrievals, with inputs, outputs and errors on each span.",
  },
  {
    title: "Cost you can trust",
    body: "Provider-reported and estimated costs are kept apart everywhere. Budgets per day, month or agent, with alerts before the invoice.",
  },
  {
    title: "Errors, grouped",
    body: "Rate limits, timeouts, invalid responses and tool failures grouped by cause, linked to the exact trace where each one happened.",
  },
  {
    title: "Live activity",
    body: "Executions, model calls and failures stream in as they happen, filtered by agent, environment and status.",
  },
  {
    title: "Alerts that reach you",
    body: "Failure rate, latency, spend, inactivity, token spikes and repeated errors, delivered to Slack, Discord, email or a signed webhook.",
  },
  {
    title: "Framework agnostic",
    body: "TypeScript and Python SDKs, OpenAI and Anthropic wrappers, a LangChain handler, OpenTelemetry GenAI spans, or plain HTTP.",
  },
];

export default async function Landing() {
  const [user, users, h] = await Promise.all([getSessionUser(), userCount(), headers()]);
  const nonce = h.get("x-nonce") ?? undefined;
  const primary = user ? { href: "/projects", label: "Open dashboard" } : users === 0 ? { href: "/signup", label: "Create the first account" } : { href: "/login", label: "Sign in" };

  return (
    <div className="min-h-dvh">
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD).replace(/</g, "\\u003c") }} />
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Logo />
        <nav className="flex items-center gap-5 text-[13px]">
          <a href="https://github.com/aijacob/agentpulse" className="text-fg-muted hover:text-fg">GitHub</a>
          <a href="#quick-start" className="hidden text-fg-muted hover:text-fg sm:inline">Quick start</a>
          <Link href={primary.href} className={buttonVariants({ variant: "secondary", size: "sm" })}>{primary.label}</Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-20 pt-10 lg:grid-cols-[1fr_1.1fr] lg:pt-16">
          <div>
            <h1 className="max-w-xl text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl">See everything your AI agents do.</h1>
            <p className="mt-5 max-w-lg text-[15px] leading-relaxed text-fg-muted">
              AgentPulse is open-source observability for AI agents and LLM applications. Trace every execution, inspect every model and tool call, track
              tokens and spend, and catch failures before your users do. It runs on your own infrastructure, so prompts and responses never leave it.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href={primary.href} className={buttonVariants({ variant: "primary", size: "lg" })}>{primary.label}</Link>
              <a href="https://github.com/aijacob/agentpulse" className={buttonVariants({ variant: "ghost", size: "lg" })}>View the source</a>
            </div>
            <p className="mt-6 text-xs text-fg-faint">Apache-2.0. Self-hosted with Docker Compose and PostgreSQL.</p>
          </div>

          <figure className="rounded-lg border border-line bg-panel" aria-label="Illustration of a trace timeline">
            <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
              <span className="text-[13px] font-medium">support-triage.run</span>
              <span className="text-xs text-fg-muted">6 spans, 1 recovered error, $0.0119</span>
            </div>
            <ul className="py-1.5">
              {SAMPLE.map((s) => (
                <li key={s.name} className="grid grid-cols-[minmax(130px,38%)_1fr] items-center gap-2 px-4 py-1.5 text-[13px]">
                  <span className="flex min-w-0 items-center gap-2" style={{ paddingLeft: s.depth * 14 }}>
                    <span className="inline-block size-2 shrink-0 rounded-sm" style={{ background: s.error ? "var(--color-bad)" : COLORS[s.type] }} />
                    <span className={s.error ? "truncate text-bad" : "truncate"}>{s.name}</span>
                  </span>
                  <span className="relative h-4">
                    <span
                      className="absolute top-1/2 h-2.5 -translate-y-1/2 rounded-sm"
                      style={{ left: `${s.start}%`, width: `${Math.max(s.dur, 1)}%`, background: s.error ? "var(--color-bad)" : COLORS[s.type], opacity: 0.85 }}
                    />
                    <span
                      className="tabular absolute top-1/2 -translate-y-1/2 whitespace-nowrap text-[11px] text-fg-muted"
                      style={s.start + s.dur > 70 ? { right: `${100 - s.start + 1}%` } : { left: `calc(${s.start + s.dur}% + 6px)` }}
                    >
                      {s.meta}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            <figcaption className="border-t border-line px-4 py-2 text-[11px] text-fg-faint">Illustrative example. This is how a real execution looks in the trace view.</figcaption>
          </figure>
        </section>

        <section className="border-y border-line bg-panel/60">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-16 lg:grid-cols-[320px_1fr]">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">Why AgentPulse exists</h2>
              <p className="mt-3 text-[13px] leading-relaxed text-fg-muted">
                An agent run is not one request. It is a chain of model calls, tools and retries that can fail halfway, loop, or quietly spend money.
                Logs show fragments. AgentPulse shows the whole execution, with the numbers that matter attached to each step.
              </p>
            </div>
            <dl className="grid gap-x-10 gap-y-7 sm:grid-cols-2">
              {CAPABILITIES.map((c) => (
                <div key={c.title}>
                  <dt className="text-[14px] font-medium">{c.title}</dt>
                  <dd className="mt-1.5 text-[13px] leading-relaxed text-fg-muted">{c.body}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="quick-start" className="mx-auto grid max-w-6xl gap-10 px-5 py-16 lg:grid-cols-2">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Running in two minutes</h2>
            <p className="mt-3 max-w-md text-[13px] leading-relaxed text-fg-muted">
              Clone the repository and start it with Docker. The dashboard runs on port 3000, bound to localhost. Create the first account, generate an API key,
              and add a few lines to your agent.
            </p>
            <div className="mt-5">
              <CodeBlock code={"git clone https://github.com/aijacob/agentpulse.git\ncd agentpulse\ndocker compose up -d"} language="Shell" />
            </div>
          </div>
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Your data stays yours</h2>
            <ul className="mt-3 space-y-2.5 text-[13px] leading-relaxed text-fg-muted">
              <li>Secrets, tokens and card numbers are redacted on the server before anything is stored, and you can add your own sensitive field names.</li>
              <li>Payload capture can be switched off per project. Retention is configurable, and data can be exported or deleted at any time.</li>
              <li>Passwords use Argon2id, API keys and sessions are stored as hashes, and webhook secrets are encrypted at rest.</li>
              <li>Roles separate viewers, members, admins and owners. Sensitive actions are written to an audit log.</li>
            </ul>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-8 text-xs text-fg-faint">
          <span className="flex items-center gap-2">
            <LogoMark className="size-4" />
            AgentPulse is an open-source project created and maintained by{" "}
            <a href="https://www.athuliyjujacob.com" className="text-fg-muted hover:text-fg">Athul Iyju Jacob</a>.
          </span>
          <span className="flex gap-4">
            <a href="https://github.com/aijacob/agentpulse" className="hover:text-fg">Source</a>
            <a href="https://github.com/aijacob/agentpulse/blob/main/LICENSE" className="hover:text-fg">Apache-2.0</a>
            <a href="https://github.com/aijacob" className="hover:text-fg">@aijacob</a>
          </span>
        </div>
      </footer>
    </div>
  );
}
