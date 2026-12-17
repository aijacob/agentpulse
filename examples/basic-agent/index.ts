/**
 * A simulated customer-support agent. It makes no real model calls, so you can
 * run it without any provider API key and watch the traces arrive.
 *
 *   AGENTPULSE_API_KEY=ap_live_... AGENTPULSE_ENDPOINT=http://localhost:3000 pnpm start
 */
import { AgentPulse } from "@aijacob/agentpulse";

const pulse = new AgentPulse({ environment: "development" });
if (!pulse.enabled) {
  console.error("Set AGENTPULSE_API_KEY (and AGENTPULSE_ENDPOINT if the server is not on localhost:3000).");
  process.exit(1);
}

const agent = pulse.agent({ name: "Support triage (example)", framework: "custom", model: "simulated-model" });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const tickets = ["Where is my order #4821?", "I was charged twice", "How do I reset my password?", "Cancel my subscription"];

async function handle(ticket: string, i: number) {
  return agent.trace(
    async (trace) => {
      const docs = await trace.withSpan({ name: "search_help_center", type: "retrieval", input: { query: ticket } }, async () => {
        await sleep(40 + Math.random() * 120);
        return ["refund-policy.md", "shipping-times.md"];
      });

      const plan = await trace.withSpan({ name: "plan", type: "llm", model: "simulated-model", provider: "example" }, async (span) => {
        await sleep(200 + Math.random() * 400);
        span.setUsage({ promptTokens: 600 + Math.floor(Math.random() * 400), completionTokens: 60 + Math.floor(Math.random() * 60) });
        return { action: ticket.includes("order") ? "lookup_order" : "answer", docs };
      });

      if (plan.action === "lookup_order") {
        await trace.withSpan({ name: "lookup_order", type: "tool", input: { orderId: "4821" } }, async () => {
          await sleep(80);
          // One run fails, to show error capture and grouping.
          if (i === 4) throw new Error("Order service returned 503");
          return { status: "shipped" };
        });
      }

      return trace.withSpan({ name: "respond", type: "llm", model: "simulated-model", provider: "example" }, async (span) => {
        await sleep(300 + Math.random() * 600);
        span.setUsage({ promptTokens: 900, completionTokens: 120 });
        return `Thanks for reaching out about: ${ticket}`;
      });
    },
    { name: "handle-ticket", input: { ticket }, userId: `customer_${(i % 5) + 1}`, tags: ["example"] },
  );
}

for (let i = 0; i < 8; i++) {
  const ticket = tickets[i % tickets.length]!;
  try {
    const reply = await handle(ticket, i);
    console.log(`ok   ${ticket} -> ${reply}`);
  } catch (error) {
    console.log(`fail ${ticket}: ${(error as Error).message}`);
  }
}

await pulse.shutdown();
console.log("Done. Open the Traces page in AgentPulse.");
