# agentpulse (Python SDK)

Python SDK for [AgentPulse](https://github.com/aijacob/agentpulse), open-source observability for AI agents and LLM applications.

- No required dependencies (standard library only)
- Sync and async: context managers, decorators and `async with`
- Context propagation with `contextvars`, so nested calls and asyncio tasks attach to the right trace
- Background batching with retries and backoff; it never raises into your code
- OpenAI, Anthropic and LangChain integrations

Requires Python 3.9 or newer.

## Install

```bash
pip install "agentpulse @ git+https://github.com/aijacob/agentpulse#subdirectory=sdks/python"
# with the LangChain integration
pip install "agentpulse[langchain] @ git+https://github.com/aijacob/agentpulse#subdirectory=sdks/python"
```

From a checkout of this repository, `pip install ./sdks/python` does the same. The name `agentpulse` on PyPI belongs to a different project, so do not install it with a bare `pip install agentpulse`.

## Quick start

```python
from agentpulse import AgentPulse

pulse = AgentPulse()  # reads AGENTPULSE_API_KEY and AGENTPULSE_ENDPOINT
agent = pulse.agent("Customer support agent", framework="custom")

with agent.trace("handle-ticket", input={"ticket": "Where is my order?"}, user_id="user_42") as trace:
    with trace.span("search-orders", type="tool", input={"customer": 42}) as span:
        span.set_output({"orders": 1})

    with trace.span("draft-reply", type="llm", model="gpt-4o-mini", provider="openai") as span:
        reply = "Your order ships tomorrow."
        span.set_usage(prompt_tokens=412, completion_tokens=38)
        span.set_output(reply)

    trace.set_output(reply)

pulse.shutdown()  # flush before a short-lived process exits
```

Exceptions raised inside a `with` block are recorded on the span and the trace, then re-raised.

## Decorators

```python
@pulse.observe(type="retrieval")
async def search(query: str) -> list[str]:
    ...

@agent.observe()                      # one trace per call
async def handle(ticket: str) -> str:
    docs = await search(ticket)       # becomes a child span
    return await answer(ticket, docs)
```

`@pulse.observe` outside a trace creates a one-span trace, so it is safe to use on any function.

## Integrations

```python
from openai import OpenAI
from agentpulse.integrations.openai import observe_openai

client = observe_openai(OpenAI(), pulse)        # also AsyncOpenAI and OpenAI-compatible base URLs
with agent.trace("chat"):
    client.chat.completions.create(model="gpt-4o-mini", messages=[{"role": "user", "content": "Hi"}])
```

```python
from anthropic import Anthropic
from agentpulse.integrations.anthropic import observe_anthropic

client = observe_anthropic(Anthropic(), pulse)  # also AsyncAnthropic
```

```python
from agentpulse.integrations.langchain import AgentPulseCallbackHandler

handler = AgentPulseCallbackHandler(pulse.agent("RAG bot", framework="langchain"))
chain.invoke({"question": "What changed?"}, config={"callbacks": [handler]})
```

Streaming calls (`stream=True`) are supported; the span ends when the stream is consumed or closed.

## API

| Call | Description |
| --- | --- |
| `AgentPulse(api_key=None, endpoint=None, environment=None, enabled=None, capture_payloads=True, redact=None, flush_interval=1.0, max_batch_size=100, max_queue_size=10000, timeout=10.0, max_retries=3, on_error=None, debug=False)` | Client. Create one per process. Disabled (a no-op) when there is no API key. |
| `pulse.agent(name, framework=None, model=None, description=None, environment=None)` | Declares an agent. |
| `agent.trace(name=None, input=None, metadata=None, user_id=None, session_id=None, tags=None, root_span=True)` | Starts a trace. Use with `with` / `async with`, or call `trace.end()`. |
| `agent.observe(name=None, capture_input=True, capture_output=True)` | Decorator: each call is a trace. |
| `pulse.trace(name=None, **kwargs)` | A trace without an agent. |
| `trace.span(name, type="custom", parent=None, input=None, metadata=None, model=None, provider=None)` | Creates a span. Parent defaults to the active span, else the root span. |
| `span.span(name, type=..., **kwargs)` | Creates a child span. |
| `pulse.span(name, type="custom", **kwargs)` | Context manager for a span in the active trace, or a one-span trace. |
| `pulse.observe(name=None, type="function", capture_input=True, capture_output=True)` | Decorator: each call is a span. |
| `span.set_input / set_output / set_metadata(**kw) / set_model(model, provider) / set_usage(prompt_tokens, completion_tokens, total_tokens) / set_cost(usd) / set_error(exc)` | Span setters. `set_cost` records a provider-reported cost. |
| `trace.set_input / set_output / set_metadata / set_user / set_session / add_tags / set_error` | Trace setters. |
| `pulse.current_trace() / pulse.current_span()` | The active trace and span. |
| `pulse.flush(timeout=10.0) / pulse.shutdown()` | Sends queued events. Queued events are also flushed at interpreter exit. |

Span types: `agent`, `llm`, `tool`, `function`, `retrieval`, `http`, `custom`.

## Privacy

Set `capture_payloads=False` to send only timings, tokens, models and errors, or pass `redact=lambda value, field: ...` to scrub data before it leaves the process. The server applies its own redaction and retention settings as well.

## License

Apache-2.0. AgentPulse is an open-source project created and maintained by [Athul Iyju Jacob](https://www.athuliyjujacob.com).
