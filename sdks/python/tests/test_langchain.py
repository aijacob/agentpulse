import json
from typing import Any, Dict, List

from langchain_core.language_models.fake_chat_models import FakeListChatModel
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableLambda
from langchain_core.tools import tool

from agentpulse import AgentPulse
from agentpulse.integrations.langchain import AgentPulseCallbackHandler


class FakeServer:
    def __init__(self):
        self.batches: List[Dict[str, Any]] = []

    def send(self, url, body, headers, timeout):
        self.batches.append(json.loads(body))
        return 200

    def spans(self):
        return [e["body"] for b in self.batches for e in b["batch"] if e["type"] == "span"]

    def traces(self):
        return [e["body"] for b in self.batches for e in b["batch"] if e["type"] == "trace"]


def make():
    server = FakeServer()
    pulse = AgentPulse(api_key="ap_live_test", endpoint="http://ap.test", flush_interval=60, _sender=server.send)
    return server, pulse


def test_chain_becomes_one_trace_with_nested_spans():
    server, pulse = make()
    handler = AgentPulseCallbackHandler(pulse.agent("RAG bot", framework="langchain"))
    prompt = ChatPromptTemplate.from_messages([("system", "Be brief."), ("user", "{question}")])
    chain = prompt | FakeListChatModel(responses=["Paris"]) | StrOutputParser()
    assert chain.invoke({"question": "Capital of France?"}, config={"callbacks": [handler]}) == "Paris"
    pulse.flush(5)

    traces = server.traces()
    assert len({t["id"] for t in traces}) == 1
    end = traces[-1]
    assert end["status"] == "success"
    assert end["agent"]["name"] == "RAG bot"
    spans = server.spans()
    by_type = {}
    for s in spans:
        by_type.setdefault(s["type"], []).append(s)
    assert len(by_type["llm"]) == 1
    ids = {s["id"] for s in spans}
    for s in spans:
        if s.get("parentId"):
            assert s["parentId"] in ids
    assert by_type["llm"][0]["output"]


def test_tool_errors_are_captured():
    server, pulse = make()
    handler = AgentPulseCallbackHandler(pulse)

    @tool
    def lookup_order(order_id: str) -> str:
        """Looks up an order."""
        raise RuntimeError("upstream returned 503")

    try:
        lookup_order.invoke({"order_id": "42"}, config={"callbacks": [handler]})
    except RuntimeError:
        pass
    pulse.flush(5)
    span = next(s for s in server.spans() if s["type"] == "tool")
    assert span["name"] == "lookup_order"
    assert span["error"]["message"] == "upstream returned 503"
    assert server.traces()[-1]["status"] == "error"


def test_runs_inside_an_existing_trace_attach_to_it():
    server, pulse = make()
    handler = AgentPulseCallbackHandler(pulse)
    agent = pulse.agent("Outer")
    with agent.trace("outer") as trace:
        RunnableLambda(lambda x: x + 1).invoke(1, config={"callbacks": [handler]})
    pulse.flush(5)
    assert len({t["id"] for t in server.traces()}) == 1
    inner = next(s for s in server.spans() if s["type"] != "agent")
    assert inner["traceId"] == trace.id
    assert inner["parentId"] == trace.root.id
