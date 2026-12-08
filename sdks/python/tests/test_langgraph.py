import json
from typing import Any, Dict, List, TypedDict

import pytest

langgraph = pytest.importorskip("langgraph")

from langchain_core.language_models.fake_chat_models import FakeListChatModel  # noqa: E402
from langgraph.graph import END, START, StateGraph  # noqa: E402

from agentpulse import AgentPulse  # noqa: E402
from agentpulse.integrations.langchain import AgentPulseCallbackHandler  # noqa: E402


class State(TypedDict):
    question: str
    answer: str


def test_langgraph_runs_through_the_langchain_handler():
    batches: List[Dict[str, Any]] = []

    def send(url, body, headers, timeout):
        batches.append(json.loads(body))
        return 200

    pulse = AgentPulse(api_key="ap_live_test", endpoint="http://ap.test", flush_interval=60, _sender=send)
    model = FakeListChatModel(responses=["42"])

    def think(state: State) -> Dict[str, Any]:
        return {"answer": model.invoke(state["question"]).content}

    def polish(state: State) -> Dict[str, Any]:
        return {"answer": state["answer"] + "!"}

    graph = StateGraph(State)
    graph.add_node("think", think)
    graph.add_node("polish", polish)
    graph.add_edge(START, "think")
    graph.add_edge("think", "polish")
    graph.add_edge("polish", END)
    app = graph.compile()

    handler = AgentPulseCallbackHandler(pulse.agent("Graph agent", framework="langgraph"))
    result = app.invoke({"question": "meaning of life?", "answer": ""}, config={"callbacks": [handler]})
    assert result["answer"] == "42!"
    pulse.flush(5)

    events = [e for b in batches for e in b["batch"]]
    traces = [e["body"] for e in events if e["type"] == "trace"]
    spans = [e["body"] for e in events if e["type"] == "span"]
    assert len({t["id"] for t in traces}) == 1
    assert traces[-1]["status"] == "success"
    names = {s["name"] for s in spans}
    assert {"think", "polish"} <= names
    llm = [s for s in spans if s["type"] == "llm"]
    assert len(llm) == 1
    think_span = next(s for s in spans if s["name"] == "think")
    # The model call made inside the "think" node nests under it.
    ids = {s["id"]: s for s in spans}
    parent = ids.get(llm[0]["parentId"])
    while parent is not None and parent["name"] != "think":
        parent = ids.get(parent.get("parentId"))
    assert parent is not None and parent["id"] == think_span["id"]
