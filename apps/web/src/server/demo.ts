import "server-only";
import crypto from "node:crypto";
import { modelPrices } from "@agentpulse/database";
import { parseIngestBatch, type IngestEvent } from "@agentpulse/shared";
import { db } from "./db";
import { createProject } from "./accounts";
import { ingestBatch } from "./ingest/pipeline";
import { invalidateIngestSettings } from "./ingest/settings-cache";

/**
 * Generates a clearly labelled demo project. All data goes through the real
 * ingestion pipeline, so every screen shows exactly what it would for a real
 * application. Prices in the demo are illustrative, not current list prices.
 */

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hex = (bytes: number) => crypto.randomBytes(bytes).toString("hex");

const DEMO_PRICES = [
  { modelPattern: "demo-gpt-mini*", provider: "openai", inputPerMTok: 0.15, outputPerMTok: 0.6 },
  { modelPattern: "demo-claude-sonnet*", provider: "anthropic", inputPerMTok: 3, outputPerMTok: 15 },
  { modelPattern: "demo-gemini-flash*", provider: "google", inputPerMTok: 0.1, outputPerMTok: 0.4 },
];

interface AgentSpec {
  name: string;
  environment: string;
  framework: string;
  model: string;
  provider: string;
  description: string;
  weight: number;
  tools: string[];
  failRate: number;
  questions: string[];
}

const AGENTS: AgentSpec[] = [
  {
    name: "Support triage",
    environment: "production",
    framework: "langchain",
    model: "demo-gpt-mini-2025",
    provider: "openai",
    description: "Classifies inbound tickets and drafts first replies.",
    weight: 0.4,
    tools: ["lookup_order", "search_help_center"],
    failRate: 0.04,
    questions: ["Where is my order #48213?", "How do I reset my password?", "I was charged twice this month", "Can I change my delivery address?"],
  },
  {
    name: "Research assistant",
    environment: "production",
    framework: "custom",
    model: "demo-claude-sonnet-4",
    provider: "anthropic",
    description: "Answers analyst questions with cited sources from the document store.",
    weight: 0.25,
    tools: ["vector_search", "fetch_document"],
    failRate: 0.06,
    questions: ["Summarise Q3 churn drivers", "Compare our pricing with the top three competitors", "What did customers say about onboarding?"],
  },
  {
    name: "Invoice extractor",
    environment: "staging",
    framework: "crewai",
    model: "demo-gemini-flash-2",
    provider: "google",
    description: "Extracts line items and totals from uploaded PDF invoices.",
    weight: 0.2,
    tools: ["parse_pdf", "validate_totals"],
    failRate: 0.12,
    questions: ["invoice-2291.pdf", "invoice-2292.pdf", "acme-march.pdf"],
  },
  {
    name: "Code review bot",
    environment: "development",
    framework: "openai-agents",
    model: "demo-gpt-mini-2025",
    provider: "openai",
    description: "Reviews pull requests and suggests fixes.",
    weight: 0.15,
    tools: ["get_diff", "run_linter"],
    failRate: 0.08,
    questions: ["Review PR #812", "Review PR #815", "Review PR #820"],
  },
];

const FAILURES = [
  { type: "RateLimitError", message: "429 Too Many Requests: rate limit reached for requests per minute", where: "llm" as const },
  { type: "TimeoutError", message: "Request timed out after 30000 ms", where: "llm" as const },
  { type: "ToolExecutionError", message: "lookup_order failed: upstream returned 503", where: "tool" as const },
  { type: "ValidationError", message: "Model returned invalid JSON: expected property 'total' at position 212", where: "llm" as const },
];

function pick<T>(r: () => number, items: T[]): T {
  return items[Math.floor(r() * items.length)]!;
}

function buildTrace(r: () => number, start: number): IngestEvent[] {
  const roll = r();
  let acc = 0;
  const agent = AGENTS.find((a) => (acc += a.weight) >= roll) ?? AGENTS[0]!;
  const traceId = hex(16);
  const rootId = hex(8);
  const question = pick(r, agent.questions);
  const events: unknown[] = [];
  let t = start + 5 + Math.floor(r() * 20);
  const failing = r() < agent.failRate;
  const failure = failing ? pick(r, FAILURES) : null;
  let failed = false;

  const pushSpan = (body: Record<string, unknown>) => events.push({ type: "span", body: { traceId, parentId: rootId, ...body } });

  // Retrieval or first tool
  const toolName = pick(r, agent.tools);
  const toolMs = 40 + Math.floor(r() * 400);
  const toolFails = failure?.where === "tool";
  pushSpan({
    id: hex(8),
    name: toolName,
    type: toolName.includes("search") ? "retrieval" : "tool",
    startedAt: t,
    endedAt: t + toolMs,
    input: { query: question },
    output: toolFails ? undefined : { results: Math.floor(r() * 6) + 1 },
    error: toolFails ? { type: failure!.type, message: failure!.message } : undefined,
  });
  t += toolMs + 5;
  if (toolFails) failed = true;

  const llmCalls = failed ? 0 : 1 + Math.floor(r() * 2.4);
  for (let i = 0; i < llmCalls && !failed; i++) {
    const prompt = 400 + Math.floor(r() * 2600);
    const completion = 80 + Math.floor(r() * 700);
    const latency = 450 + Math.floor(completion * (agent.provider === "anthropic" ? 9 : 5) * (0.6 + r()));
    const isLast = i === llmCalls - 1;
    const llmFails = failure && failure.where === "llm" && isLast;
    pushSpan({
      id: hex(8),
      name: i === 0 ? "plan" : "respond",
      type: "llm",
      provider: agent.provider,
      model: agent.model,
      startedAt: t,
      endedAt: t + (llmFails && failure!.type === "TimeoutError" ? 30000 : latency),
      input: [
        { role: "system", content: `You are the ${agent.name.toLowerCase()}.` },
        { role: "user", content: question },
      ],
      output: llmFails ? undefined : { role: "assistant", content: i === 0 ? "I will look this up and answer step by step." : `Here is what I found for: ${question}` },
      usage: llmFails ? { promptTokens: prompt } : { promptTokens: prompt, completionTokens: completion },
      metadata: { temperature: 0.2, attempt: 1 },
      error: llmFails ? { type: failure!.type, message: failure!.message } : undefined,
    });
    t += latency + 10;
    if (llmFails) failed = true;
    if (!failed && i === 0 && agent.tools[1] && r() < 0.6) {
      const ms = 30 + Math.floor(r() * 250);
      pushSpan({ id: hex(8), name: agent.tools[1], type: "tool", startedAt: t, endedAt: t + ms, input: { ref: hex(3) }, output: { ok: true } });
      t += ms + 5;
    }
  }

  const endedAt = t + 3;
  events.unshift({
    type: "trace",
    body: {
      id: traceId,
      name: `${agent.name.toLowerCase().replace(/ /g, "-")}.run`,
      agent: { name: agent.name, environment: agent.environment, framework: agent.framework, model: agent.model, description: agent.description },
      startedAt: start,
      endedAt,
      status: failed ? "error" : "success",
      input: { message: question },
      output: failed ? undefined : { answer: `Resolved: ${question}` },
      userId: `user_${1 + Math.floor(r() * 40)}`,
      sessionId: `sess_${hex(4)}`,
      tags: ["demo"],
      error: failed ? { type: failure!.type, message: failure!.message } : undefined,
    },
  });
  events.push({
    type: "span",
    body: { id: rootId, traceId, name: agent.name, type: "agent", startedAt: start, endedAt, input: { message: question }, error: failed ? { type: failure!.type, message: failure!.message } : undefined },
  });

  const parsed = parseIngestBatch({ batch: events });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value.events;
}

export async function createDemoProject(orgId: string, traces = 360): Promise<string> {
  const project = await createProject(orgId, "Demo (sample data)", true);
  await db.insert(modelPrices).values(DEMO_PRICES.map((p) => ({ projectId: project.id, ...p })));
  invalidateIngestSettings(project.id);

  const r = rng(20261207);
  const now = Date.now();
  const sevenDays = 7 * 86_400_000;
  const starts: number[] = [];
  for (let i = 0; i < traces; i++) {
    // More traffic recently, and a busier last hour so the live views look alive.
    const recent = r() < 0.15;
    const offset = recent ? r() * 3_600_000 : Math.pow(r(), 1.4) * sevenDays;
    starts.push(now - offset - 60_000);
  }
  starts.sort((a, b) => a - b);

  let batch: IngestEvent[] = [];
  for (const start of starts) {
    batch.push(...buildTrace(r, start));
    if (batch.length >= 400) {
      await ingestBatch(project.id, batch, { kind: "sdk", name: "agentpulse-demo", version: "0.1.0" });
      batch = [];
    }
  }
  if (batch.length) await ingestBatch(project.id, batch, { kind: "sdk", name: "agentpulse-demo", version: "0.1.0" });
  return project.id;
}
