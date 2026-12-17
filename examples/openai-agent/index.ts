/**
 * A small tool-using agent on the OpenAI API (or any OpenAI-compatible API).
 *
 *   OPENAI_API_KEY=... AGENTPULSE_API_KEY=ap_live_... pnpm start
 *   # optional: OPENAI_BASE_URL=https://openrouter.ai/api/v1 OPENAI_MODEL=...
 */
import OpenAI from "openai";
import { AgentPulse } from "@aijacob/agentpulse";
import { observeOpenAI } from "@aijacob/agentpulse/openai";

if (!process.env.OPENAI_API_KEY) {
  console.error("Set OPENAI_API_KEY to run this example. For a version without a model key, run examples/basic-agent.");
  process.exit(1);
}

const pulse = new AgentPulse();
const openai = observeOpenAI(new OpenAI({ baseURL: process.env.OPENAI_BASE_URL }), pulse);
const model = process.env.OPENAI_MODEL ?? "gpt-4o-mini";
const agent = pulse.agent({ name: "Weather assistant (example)", framework: "openai", model });

const tools = [
  {
    type: "function" as const,
    function: {
      name: "get_weather",
      description: "Current weather for a city",
      parameters: { type: "object", properties: { city: { type: "string" } }, required: ["city"] },
    },
  },
];

const answer = await agent.trace(
  async (trace) => {
    const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [{ role: "user", content: "Should I take an umbrella in Dubai today?" }];
    for (let step = 0; step < 4; step++) {
      const res = await openai.chat.completions.create({ model, messages, tools });
      const choice = res.choices[0]!;
      messages.push(choice.message);
      if (!choice.message.tool_calls?.length) return choice.message.content;
      for (const call of choice.message.tool_calls) {
        if (call.type !== "function") continue;
        const result = await trace.withSpan({ name: call.function.name, type: "tool", input: call.function.arguments }, async () => {
          // A stub tool: replace with a real weather API.
          return { city: JSON.parse(call.function.arguments).city, condition: "sunny", rainChance: 0.02 };
        });
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
      }
    }
    return "Stopped after 4 steps.";
  },
  { name: "umbrella-question" },
);

console.log(answer);
await pulse.shutdown();
