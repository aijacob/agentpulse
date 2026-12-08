# Trace LangGraph agents with AgentPulse

LangGraph runs on LangChain's callback system, so the AgentPulse LangChain handler traces graphs too: each graph invocation becomes a trace, each node becomes a span, and model calls, tools and retrievers made inside a node nest under that node. This is covered by an automated test in [`sdks/python/tests/test_langgraph.py`](../../sdks/python/tests/test_langgraph.py).

```python
from typing import TypedDict
from langgraph.graph import StateGraph, START, END

from agentpulse import AgentPulse
from agentpulse.integrations.langchain import AgentPulseCallbackHandler

class State(TypedDict):
    question: str
    answer: str

def think(state: State):
    return {"answer": llm.invoke(state["question"]).content}

graph = StateGraph(State)
graph.add_node("think", think)
graph.add_edge(START, "think")
graph.add_edge("think", END)
app = graph.compile()

pulse = AgentPulse()
handler = AgentPulseCallbackHandler(pulse.agent("Planner", framework="langgraph"))
app.invoke({"question": "Plan a launch", "answer": ""}, config={"callbacks": [handler]})
```

What you see in AgentPulse:

- the full graph run as one timeline, node by node;
- token usage and cost per model call, rolled up per run and per agent;
- errors in a node linked to the exact step where they happened;
- loops and retries as repeated node spans, which makes runaway graphs easy to spot (pair it with a token-spike or latency alert).

A graph-aware view (state diffs between nodes, edge visualisation) is on the [roadmap](../../ROADMAP.md).
