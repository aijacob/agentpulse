"""A simulated research agent instrumented with the AgentPulse Python SDK.

Needs no model API key:

    pip install ../../sdks/python
    AGENTPULSE_API_KEY=ap_live_... AGENTPULSE_ENDPOINT=http://localhost:3000 python agent.py
"""

import asyncio
import random

from agentpulse import AgentPulse

pulse = AgentPulse(environment="development")
agent = pulse.agent("Research assistant (example)", framework="custom", model="simulated-model")


@pulse.observe(type="retrieval")
async def search(query: str) -> list:
    await asyncio.sleep(random.uniform(0.05, 0.2))
    return [f"doc-{i}" for i in range(3)]


@pulse.observe(type="llm")
async def summarise(question: str, docs: list) -> str:
    await asyncio.sleep(random.uniform(0.3, 0.8))
    span = pulse.current_span()
    span.set_model("simulated-model", "example").set_usage(prompt_tokens=1200, completion_tokens=180)
    if "fail" in question:
        raise TimeoutError("Request timed out after 30000 ms")
    return f"{len(docs)} sources say yes."


@agent.observe()
async def answer(question: str) -> str:
    docs = await search(question)
    return await summarise(question, docs)


async def main() -> None:
    if not pulse.enabled:
        raise SystemExit("Set AGENTPULSE_API_KEY (and AGENTPULSE_ENDPOINT if needed).")
    questions = ["Did churn drop in Q3?", "Is onboarding faster now?", "please fail this one", "What do users ask most?"]
    results = await asyncio.gather(*(answer(q) for q in questions), return_exceptions=True)
    for q, r in zip(questions, results):
        print(("fail " if isinstance(r, Exception) else "ok   ") + f"{q}: {r}")
    pulse.shutdown()


if __name__ == "__main__":
    asyncio.run(main())
