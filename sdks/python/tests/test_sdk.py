import asyncio
import json
import threading
from typing import Any, Dict, List

import pytest

from agentpulse import AgentPulse
from agentpulse._util import to_serializable
from agentpulse.integrations.anthropic import observe_anthropic
from agentpulse.integrations.openai import observe_openai


class FakeServer:
    def __init__(self, statuses: List[int] = None):
        self.statuses = list(statuses or [])
        self.batches: List[Dict[str, Any]] = []
        self.calls = 0
        self.lock = threading.Lock()

    def send(self, url: str, body: bytes, headers: Dict[str, str], timeout: float) -> int:
        with self.lock:
            self.calls += 1
            status = self.statuses.pop(0) if self.statuses else 200
            assert headers["Authorization"] == "Bearer ap_live_test"
            assert url == "http://ap.test/api/v1/ingest"
            if status == 200:
                self.batches.append(json.loads(body))
            return status

    def events(self):
        return [e for b in self.batches for e in b["batch"]]

    def spans(self):
        return [e["body"] for e in self.events() if e["type"] == "span"]

    def traces(self):
        return [e["body"] for e in self.events() if e["type"] == "trace"]


def make(server: FakeServer, **kwargs) -> AgentPulse:
    return AgentPulse(
        api_key="ap_live_test", endpoint="http://ap.test", flush_interval=60, _sender=server.send, **kwargs
    )


def test_trace_with_nested_spans():
    server = FakeServer()
    pulse = make(server)
    agent = pulse.agent("Support", framework="custom", environment="Production")
    with agent.trace("handle", input={"q": "hi"}, user_id="u1") as trace:
        with trace.span("plan", type="llm", model="m", provider="p") as span:
            span.set_usage(prompt_tokens=10, completion_tokens=5)
            inner = pulse.current_trace().span("inner", type="tool")
            inner.end()
        with pulse.span("helper", type="function"):
            pass
        trace.set_output({"answer": 42})
    assert pulse.flush(5)
    spans = {s["name"]: s for s in server.spans()}
    root = spans["Support"]
    assert root["type"] == "agent" and "parentId" not in root
    assert spans["plan"]["parentId"] == root["id"]
    assert spans["inner"]["parentId"] == spans["plan"]["id"]
    assert spans["helper"]["parentId"] == root["id"]
    assert spans["plan"]["usage"] == {"promptTokens": 10, "completionTokens": 5}
    end = server.traces()[-1]
    assert end["status"] == "success"
    assert end["output"] == {"answer": 42}
    assert end["agent"] == {"name": "Support", "environment": "production", "framework": "custom"}
    assert len(end["id"]) == 32 and len(root["id"]) == 16
    pulse.shutdown()


def test_errors_are_recorded_and_reraised():
    server = FakeServer()
    pulse = make(server)
    with pytest.raises(ValueError):
        with pulse.agent("A").trace() as trace:
            with trace.span("tool", type="tool"):
                raise ValueError("bad input")
    pulse.flush(5)
    tool = next(s for s in server.spans() if s["name"] == "tool")
    assert tool["status"] == "error"
    assert tool["error"]["type"] == "ValueError"
    assert "bad input" in tool["error"]["stack"]
    assert server.traces()[-1]["status"] == "error"


async def test_async_decorators_and_task_isolation():
    server = FakeServer()
    pulse = make(server)
    agent = pulse.agent("A")

    @pulse.observe(type="retrieval")
    async def search(q: str) -> List[str]:
        await asyncio.sleep(0.01)
        return [q]

    @agent.observe()
    async def handle(q: str) -> str:
        docs = await search(q)
        return docs[0].upper()

    results = await asyncio.gather(*(handle(f"q{i}") for i in range(3)))
    assert results == ["Q0", "Q1", "Q2"]
    pulse.flush(5)
    roots = {s["traceId"]: s for s in server.spans() if s["type"] == "agent"}
    searches = [s for s in server.spans() if s["name"] == "search"]
    assert len(searches) == 3 and len(roots) == 3
    for s in searches:
        assert s["parentId"] == roots[s["traceId"]]["id"]
        assert s["input"] == {"q": s["output"][0]}


def test_span_outside_trace_creates_trace():
    server = FakeServer()
    pulse = make(server)

    @pulse.observe()
    def standalone(x: int) -> int:
        return x * 2

    assert standalone(2) == 4
    pulse.flush(5)
    assert len(server.spans()) == 1
    assert server.traces()[-1]["status"] == "success"


def test_capture_off_and_redact():
    server = FakeServer()
    pulse = make(server, capture_payloads=False, redact=lambda v, f: {"r": v})
    with pulse.agent("A").trace(input="secret", metadata={"k": 1}) as t:
        t.set_output("secret")
    pulse.flush(5)
    end = server.traces()[-1]
    assert "input" not in end and "output" not in end
    assert end["metadata"] == {"r": {"k": 1}}


def test_retries_then_succeeds_and_drops_4xx():
    server = FakeServer([503, 429, 200])
    errors = []
    pulse = make(server, max_retries=3, on_error=errors.append)
    import agentpulse._transport as tr

    original_sleep = tr.time.sleep
    tr.time.sleep = lambda s: None
    try:
        with pulse.agent("A").trace():
            pass
        pulse.flush(5)
        assert server.calls == 3 and len(server.batches) == 1 and not errors
        server.statuses = [400]
        with pulse.agent("A").trace():
            pass
        pulse.flush(5)
        assert any("HTTP 400" in str(e) for e in errors)
    finally:
        tr.time.sleep = original_sleep


def test_disabled_without_key(monkeypatch):
    monkeypatch.delenv("AGENTPULSE_API_KEY", raising=False)
    pulse = AgentPulse()
    assert not pulse.enabled
    with pulse.agent("A").trace() as t:
        t.set_output(1)
    assert pulse.flush(1)


def test_to_serializable_handles_odd_values():
    class Thing:
        def __init__(self):
            self.a = 1
            self._hidden = 2

    d: Dict[str, Any] = {"t": Thing(), "e": ValueError("x"), "b": b"abc", "s": {1}}
    d["self"] = d
    out = to_serializable(d)
    assert out == {
        "t": {"a": 1},
        "e": {"name": "ValueError", "message": "x"},
        "b": "[Binary 3 bytes]",
        "s": [1],
        "self": "[Circular]",
    }


# --- provider integrations, with fake clients ------------------------------------


class Obj:
    def __init__(self, **kw):
        self.__dict__.update(kw)


def test_openai_sync_and_stream():
    server = FakeServer()
    pulse = make(server)

    class Completions:
        def create(self, **params):
            if params.get("stream"):
                return iter(
                    [
                        Obj(model="gpt-s", choices=[Obj(delta=Obj(content="Hel"))], usage=None),
                        Obj(model="gpt-s", choices=[Obj(delta=Obj(content="lo"))], usage=None),
                        Obj(model="gpt-s", choices=[], usage=Obj(prompt_tokens=4, completion_tokens=2, total_tokens=6)),
                    ]
                )
            return Obj(
                model=params["model"] + "-2025",
                choices=[Obj(message={"role": "assistant", "content": "hi"}, finish_reason="stop")],
                usage=Obj(prompt_tokens=7, completion_tokens=3, total_tokens=10),
            )

    client = Obj(base_url="https://api.openai.com/v1", chat=Obj(completions=Completions()))
    observe_openai(client, pulse)
    with pulse.agent("A").trace():
        client.chat.completions.create(model="gpt-x", messages=[{"role": "user", "content": "hello"}], temperature=0)
        for _ in client.chat.completions.create(model="gpt-s", messages=[], stream=True):
            pass
    pulse.flush(5)
    llm = [s for s in server.spans() if s["type"] == "llm"]
    assert llm[0]["model"] == "gpt-x-2025" and llm[0]["provider"] == "openai"
    assert llm[0]["usage"] == {"promptTokens": 7, "completionTokens": 3, "totalTokens": 10}
    assert llm[0]["metadata"]["temperature"] == 0
    assert llm[1]["output"] == {"role": "assistant", "content": "Hello"}
    assert llm[1]["usage"]["promptTokens"] == 4


async def test_openai_async_error_outside_trace():
    server = FakeServer()
    pulse = make(server)

    class RateLimitError(Exception):
        pass

    class Completions:
        async def create(self, **params):
            raise RateLimitError("429 Too Many Requests")

    client = Obj(base_url="https://openrouter.ai/api/v1", chat=Obj(completions=Completions()))
    observe_openai(client, pulse)
    with pytest.raises(RateLimitError):
        await client.chat.completions.create(model="x", messages=[])
    pulse.flush(5)
    span = server.spans()[0]
    assert span["provider"] == "openrouter.ai"
    assert span["error"]["type"] == "RateLimitError"
    assert server.traces()[-1]["status"] == "error"


def test_anthropic_cache_tokens():
    server = FakeServer()
    pulse = make(server)

    class Messages:
        def create(self, **params):
            return Obj(
                model="claude-x",
                content=[{"type": "text", "text": "yo"}],
                stop_reason="end_turn",
                usage=Obj(input_tokens=5, cache_read_input_tokens=10, cache_creation_input_tokens=0, output_tokens=2),
            )

    client = observe_anthropic(Obj(messages=Messages()), pulse)
    with pulse.agent("A").trace():
        client.messages.create(model="claude-x", max_tokens=10, messages=[])
    pulse.flush(5)
    llm = next(s for s in server.spans() if s["type"] == "llm")
    assert llm["usage"] == {"promptTokens": 15, "completionTokens": 2}
    assert llm["metadata"]["stop_reason"] == "end_turn"


@pytest.mark.parametrize(
    "base_url,expected",
    [
        ("https://api.openai.com/v1", "openai"),
        ("https://myres.openai.azure.com/openai", "azure-openai"),
        ("https://api.evilopenai.com/v1", "evilopenai.com"),
        ("https://notazure.com/v1", "notazure.com"),
    ],
)
def test_openai_provider_ignores_look_alike_hosts(base_url: str, expected: str) -> None:
    from agentpulse.integrations.openai import _provider

    class Client:
        pass

    c = Client()
    c.base_url = base_url  # type: ignore[attr-defined]
    assert _provider(c) == expected
