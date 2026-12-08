"""Anthropic integration.

    from anthropic import Anthropic
    from agentpulse.integrations.anthropic import observe_anthropic

    client = observe_anthropic(Anthropic(), pulse)

Wraps ``messages.create`` on sync and async clients, including ``stream=True``.
Cache read and write tokens are counted as input tokens.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Dict, Tuple, TypeVar

from ._wrap import get, wrap_method

if TYPE_CHECKING:  # pragma: no cover
    from ..client import AgentPulse, Span

T = TypeVar("T")


def _input_tokens(usage: Any) -> int:
    return (
        int(get(usage, "input_tokens") or 0)
        + int(get(usage, "cache_creation_input_tokens") or 0)
        + int(get(usage, "cache_read_input_tokens") or 0)
    )


def _describe(params: Dict[str, Any]) -> Tuple[Any, Dict[str, Any]]:
    metadata = {
        k: params[k]
        for k in ("max_tokens", "temperature", "top_p", "tool_choice", "stream")
        if params.get(k) is not None
    }
    if isinstance(params.get("tools"), list):
        metadata["tools"] = len(params["tools"])
    messages = params.get("messages")
    return ({"system": params["system"], "messages": messages} if params.get("system") else messages), metadata


def observe_anthropic(client: T, pulse: AgentPulse, provider: str = "anthropic", capture_payloads: bool = True) -> T:
    """Patches an ``Anthropic`` or ``AsyncAnthropic`` client in place and returns it."""

    def extract(span: Span, result: Any) -> None:
        model = get(result, "model")
        if model:
            span.set_model(model, provider)
        usage = get(result, "usage")
        if usage is not None:
            span.set_usage(prompt_tokens=_input_tokens(usage), completion_tokens=get(usage, "output_tokens"))
            if get(usage, "cache_read_input_tokens"):
                span.set_metadata(cache_read_input_tokens=get(usage, "cache_read_input_tokens"))
        if capture_payloads:
            span.set_output(get(result, "content"))
        if get(result, "stop_reason"):
            span.set_metadata(stop_reason=get(result, "stop_reason"))

    def stream():
        state = {"text": [], "input": 0, "output": 0}

        def on_chunk(span: Span, event: Any) -> None:
            kind = get(event, "type")
            if kind == "message_start":
                message = get(event, "message")
                if get(message, "model"):
                    span.set_model(get(message, "model"), provider)
                usage = get(message, "usage")
                state["input"] = _input_tokens(usage)
                state["output"] = int(get(usage, "output_tokens") or 0)
            elif kind == "content_block_delta":
                delta = get(event, "delta")
                if get(delta, "type") == "text_delta" and get(delta, "text"):
                    state["text"].append(get(delta, "text"))
            elif kind == "message_delta":
                usage = get(event, "usage")
                if get(usage, "output_tokens") is not None:
                    state["output"] = int(get(usage, "output_tokens"))
                stop = get(get(event, "delta"), "stop_reason")
                if stop:
                    span.set_metadata(stop_reason=stop)

        def on_finish(span: Span) -> None:
            span.set_usage(prompt_tokens=state["input"], completion_tokens=state["output"])
            if capture_payloads:
                span.set_output([{"type": "text", "text": "".join(state["text"])}])

        return on_chunk, on_finish

    wrap_method(
        pulse,
        get(client, "messages"),
        "create",
        "anthropic.messages",
        provider,
        capture_payloads,
        _describe,
        extract,
        stream,
    )
    return client
