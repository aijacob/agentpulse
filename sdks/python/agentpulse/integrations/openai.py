"""OpenAI integration (also works with OpenAI-compatible clients).

    from openai import OpenAI
    from agentpulse.integrations.openai import observe_openai

    client = observe_openai(OpenAI(), pulse)

Wraps ``chat.completions.create``, ``responses.create`` and
``embeddings.create`` on sync and async clients, including ``stream=True``.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Dict, Optional, Tuple, TypeVar
from urllib.parse import urlparse

from ._wrap import get, wrap_method

if TYPE_CHECKING:  # pragma: no cover
    from ..client import AgentPulse, Span

T = TypeVar("T")

_PARAMS = ("temperature", "max_tokens", "max_completion_tokens", "max_output_tokens", "top_p", "tool_choice", "stream")


def _is_host_or_subdomain(host: str, domain: str) -> bool:
    """True for ``domain`` itself or a subdomain, never for look-alikes such as ``evilopenai.com``."""
    return host == domain or host.endswith("." + domain)


def _provider(client: Any) -> str:
    base = str(getattr(client, "base_url", "") or "")
    if not base:
        return "openai"
    host = (urlparse(base).hostname or "").lower()
    if _is_host_or_subdomain(host, "openai.com"):
        return "openai"
    if _is_host_or_subdomain(host, "azure.com"):
        return "azure-openai"
    return host[4:] if host.startswith("api.") else (host or "openai")


def _describe(params: Dict[str, Any]) -> Tuple[Any, Dict[str, Any]]:
    metadata = {k: params[k] for k in _PARAMS if params.get(k) is not None}
    if isinstance(params.get("tools"), list):
        metadata["tools"] = len(params["tools"])
    return params.get("messages", params.get("input", params.get("prompt"))), metadata


def _usage(span: Span, usage: Any) -> None:
    if usage is None:
        return
    span.set_usage(
        prompt_tokens=get(usage, "prompt_tokens", get(usage, "input_tokens")),
        completion_tokens=get(usage, "completion_tokens", get(usage, "output_tokens")),
        total_tokens=get(usage, "total_tokens"),
    )


def observe_openai(client: T, pulse: AgentPulse, provider: Optional[str] = None, capture_payloads: bool = True) -> T:
    """Patches an ``OpenAI`` or ``AsyncOpenAI`` client in place and returns it."""
    name = provider or _provider(client)
    capture = capture_payloads

    def chat_extract(span: Span, result: Any) -> None:
        model = get(result, "model")
        if model:
            span.set_model(model, name)
        _usage(span, get(result, "usage"))
        choices = get(result, "choices") or []
        if capture:
            span.set_output([get(c, "message") for c in choices])
        if choices and get(choices[0], "finish_reason"):
            span.set_metadata(finish_reason=get(choices[0], "finish_reason"))

    def chat_stream():
        parts = []

        def on_chunk(span: Span, chunk: Any) -> None:
            model = get(chunk, "model")
            if model:
                span.set_model(model, name)
            if get(chunk, "usage") is not None:
                _usage(span, get(chunk, "usage"))
            choices = get(chunk, "choices") or []
            delta = get(choices[0], "delta") if choices else None
            content = get(delta, "content")
            if content:
                parts.append(content)

        def on_finish(span: Span) -> None:
            if capture:
                span.set_output({"role": "assistant", "content": "".join(parts)})

        return on_chunk, on_finish

    def responses_extract(span: Span, result: Any) -> None:
        model = get(result, "model")
        if model:
            span.set_model(model, name)
        _usage(span, get(result, "usage"))
        if capture:
            span.set_output(get(result, "output_text") or get(result, "output"))

    def responses_stream():
        def on_chunk(span: Span, event: Any) -> None:
            if get(event, "type") == "response.completed":
                response = get(event, "response")
                responses_extract(span, response)

        return on_chunk, lambda span: None

    def embeddings_extract(span: Span, result: Any) -> None:
        model = get(result, "model")
        if model:
            span.set_model(model, name)
        _usage(span, get(result, "usage"))
        span.set_metadata(embeddings=len(get(result, "data") or []))

    chat = get(client, "chat")
    wrap_method(
        pulse,
        get(chat, "completions"),
        "create",
        "openai.chat.completions",
        name,
        capture,
        _describe,
        chat_extract,
        chat_stream,
    )
    wrap_method(
        pulse,
        get(client, "responses"),
        "create",
        "openai.responses",
        name,
        capture,
        _describe,
        responses_extract,
        responses_stream,
    )
    wrap_method(
        pulse,
        get(client, "embeddings"),
        "create",
        "openai.embeddings",
        name,
        False,
        lambda p: (None, {}),
        embeddings_extract,
    )
    return client
