"""AgentPulse Python client: agents, traces and spans."""

from __future__ import annotations

import atexit
import contextvars
import functools
import inspect
import logging
import threading
import weakref
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple, TypeVar, Union

from ._transport import Transport
from ._util import drop_none, env, error_info, new_span_id, new_trace_id, now_ms, to_serializable

logger = logging.getLogger("agentpulse")

SPAN_TYPES = ("agent", "llm", "tool", "function", "retrieval", "http", "custom")
F = TypeVar("F", bound=Callable[..., Any])

_context: contextvars.ContextVar[Optional[Tuple[Trace, Optional[Span]]]] = contextvars.ContextVar(
    "agentpulse_context", default=None
)

_live_clients: weakref.WeakSet[AgentPulse] = weakref.WeakSet()
_atexit_lock = threading.Lock()
_atexit_installed = False


def _flush_all_at_exit() -> None:
    for client in list(_live_clients):
        try:
            client.flush(timeout=5.0)
        except Exception:  # pragma: no cover - best effort at interpreter exit
            pass


class Span:
    """A unit of work inside a trace: an LLM call, a tool call, a retrieval.

    Use it as a context manager (sync or async) or call :meth:`end` yourself.
    Spans are sent when they end.
    """

    def __init__(
        self,
        client: AgentPulse,
        trace: Trace,
        name: str,
        type: str = "custom",
        parent_id: Optional[str] = None,
        input: Any = None,
        metadata: Optional[Dict[str, Any]] = None,
        model: Optional[str] = None,
        provider: Optional[str] = None,
    ) -> None:
        if type not in SPAN_TYPES:
            raise ValueError(f"Unknown span type {type!r}; use one of {', '.join(SPAN_TYPES)}")
        self._client = client
        self.trace = trace
        self.id = new_span_id()
        self.name = name
        self.type = type
        self.parent_id = parent_id
        self.started_at = now_ms()
        self.ended_at: Optional[int] = None
        self.input = input
        self.output: Any = None
        self.metadata: Dict[str, Any] = dict(metadata or {})
        self.model = model
        self.provider = provider
        self.usage: Dict[str, int] = {}
        self.cost_usd: Optional[float] = None
        self.error: Optional[Dict[str, Any]] = None
        self.status: Optional[str] = None
        self._token: Optional[contextvars.Token] = None

    @property
    def trace_id(self) -> str:
        return self.trace.id

    @property
    def ended(self) -> bool:
        return self.ended_at is not None

    # Setters --------------------------------------------------------------
    def set_input(self, value: Any) -> Span:
        self.input = value
        return self

    def set_output(self, value: Any) -> Span:
        self.output = value
        return self

    def set_metadata(self, **metadata: Any) -> Span:
        self.metadata.update(metadata)
        return self

    def set_model(self, model: str, provider: Optional[str] = None) -> Span:
        self.model = model
        if provider:
            self.provider = provider
        return self

    def set_usage(
        self,
        prompt_tokens: Optional[int] = None,
        completion_tokens: Optional[int] = None,
        total_tokens: Optional[int] = None,
    ) -> Span:
        """Records token usage. A missing total is derived on the server."""
        if prompt_tokens is not None:
            self.usage["promptTokens"] = int(prompt_tokens)
        if completion_tokens is not None:
            self.usage["completionTokens"] = int(completion_tokens)
        if total_tokens is not None:
            self.usage["totalTokens"] = int(total_tokens)
        return self

    def set_cost(self, usd: float) -> Span:
        """Records a provider-reported cost in USD. Takes precedence over server-side estimates."""
        self.cost_usd = float(usd)
        return self

    def set_error(self, error: BaseException) -> Span:
        self.error = error_info(error)
        self.status = "error"
        return self

    # Children -------------------------------------------------------------
    def span(self, name: str, type: str = "custom", **kwargs: Any) -> Span:
        """Creates a child span."""
        return self.trace.span(name, type=type, parent=self, **kwargs)

    # Lifecycle ------------------------------------------------------------
    def end(self) -> None:
        if self.ended_at is not None:
            return
        self.ended_at = now_ms()
        self._client._emit(
            "span",
            drop_none(
                {
                    "id": self.id,
                    "traceId": self.trace.id,
                    "parentId": self.parent_id,
                    "name": self.name,
                    "type": self.type,
                    "startedAt": self.started_at,
                    "endedAt": self.ended_at,
                    "status": self.status or "ok",
                    "input": self._client._payload(self.input, "input"),
                    "output": self._client._payload(self.output, "output"),
                    "metadata": self._client._metadata(self.metadata),
                    "model": self.model,
                    "provider": self.provider,
                    "usage": self.usage or None,
                    "costUsd": self.cost_usd,
                    "error": self.error,
                }
            ),
        )

    def __enter__(self) -> Span:
        self._token = _context.set((self.trace, self))
        return self

    def __exit__(self, exc_type: Any, exc: Optional[BaseException], tb: Any) -> None:
        if exc is not None and self.error is None:
            self.set_error(exc)
        if self._token is not None:
            _context.reset(self._token)
            self._token = None
        self.end()

    async def __aenter__(self) -> Span:
        return self.__enter__()

    async def __aexit__(self, exc_type: Any, exc: Optional[BaseException], tb: Any) -> None:
        self.__exit__(exc_type, exc, tb)


class Trace:
    """One agent execution. Use as a context manager, or call :meth:`end`."""

    def __init__(
        self,
        client: AgentPulse,
        name: Optional[str],
        agent: Optional[Dict[str, Any]],
        input: Any = None,
        metadata: Optional[Dict[str, Any]] = None,
        user_id: Optional[str] = None,
        session_id: Optional[str] = None,
        tags: Optional[Iterable[str]] = None,
        root_span: bool = True,
    ) -> None:
        self._client = client
        self.id = new_trace_id()
        self.name = name or (agent or {}).get("name")
        self.agent = agent
        self.started_at = now_ms()
        self.ended_at: Optional[int] = None
        self.input = input
        self.output: Any = None
        self.metadata: Dict[str, Any] = dict(metadata or {})
        self.user_id = user_id
        self.session_id = session_id
        self.tags: List[str] = list(tags or [])
        self.error: Optional[Dict[str, Any]] = None
        self.root: Optional[Span] = (
            Span(client, self, agent["name"], "agent", None, input=input) if agent and root_span else None
        )
        self._token: Optional[contextvars.Token] = None
        self._client._emit("trace", self._body())

    def set_input(self, value: Any) -> Trace:
        self.input = value
        return self

    def set_output(self, value: Any) -> Trace:
        self.output = value
        if self.root is not None:
            self.root.set_output(value)
        return self

    def set_metadata(self, **metadata: Any) -> Trace:
        self.metadata.update(metadata)
        return self

    def set_user(self, user_id: str) -> Trace:
        self.user_id = user_id
        return self

    def set_session(self, session_id: str) -> Trace:
        self.session_id = session_id
        return self

    def add_tags(self, *tags: str) -> Trace:
        self.tags.extend(tags)
        return self

    def set_error(self, error: BaseException) -> Trace:
        self.error = error_info(error)
        if self.root is not None:
            self.root.set_error(error)
        return self

    def span(self, name: str, type: str = "custom", parent: Optional[Span] = None, **kwargs: Any) -> Span:
        """Creates a span. Its parent is ``parent``, else the active span, else the root span."""
        if parent is None:
            ctx = _context.get()
            if ctx is not None and ctx[0] is self and ctx[1] is not None:
                parent = ctx[1]
            else:
                parent = self.root
        return Span(self._client, self, name, type, parent.id if parent else None, **kwargs)

    def end(self, status: Optional[str] = None) -> None:
        if self.ended_at is not None:
            return
        if self.root is not None:
            self.root.end()
        self.ended_at = now_ms()
        body = self._body()
        body["endedAt"] = self.ended_at
        body["status"] = status or ("error" if self.error else "success")
        self._client._emit("trace", body)

    def _body(self) -> Dict[str, Any]:
        return drop_none(
            {
                "id": self.id,
                "name": self.name,
                "agent": self.agent,
                "startedAt": self.started_at,
                "status": "running",
                "input": self._client._payload(self.input, "input"),
                "output": self._client._payload(self.output, "output"),
                "metadata": self._client._metadata(self.metadata),
                "userId": self.user_id,
                "sessionId": self.session_id,
                "tags": self.tags[:20] or None,
                "error": self.error,
            }
        )

    def __enter__(self) -> Trace:
        self._token = _context.set((self, self.root))
        return self

    def __exit__(self, exc_type: Any, exc: Optional[BaseException], tb: Any) -> None:
        if exc is not None and self.error is None:
            self.set_error(exc)
        if self._token is not None:
            _context.reset(self._token)
            self._token = None
        self.end()

    async def __aenter__(self) -> Trace:
        return self.__enter__()

    async def __aexit__(self, exc_type: Any, exc: Optional[BaseException], tb: Any) -> None:
        self.__exit__(exc_type, exc, tb)


def _call_signature_input(fn: Callable[..., Any], args: Tuple[Any, ...], kwargs: Dict[str, Any]) -> Any:
    try:
        bound = inspect.signature(fn).bind_partial(*args, **kwargs)
        return {k: v for k, v in bound.arguments.items() if k not in ("self", "cls")}
    except (TypeError, ValueError):
        return {"args": list(args), "kwargs": kwargs}


class Agent:
    """A named agent. Every trace started from it is attributed to it."""

    def __init__(
        self,
        client: AgentPulse,
        name: str,
        environment: str,
        framework: Optional[str] = None,
        model: Optional[str] = None,
        description: Optional[str] = None,
    ) -> None:
        self._client = client
        self.name = name
        self.info = drop_none(
            {
                "name": name,
                "environment": environment,
                "framework": framework,
                "model": model,
                "description": description,
            }
        )

    def trace(self, name: Optional[str] = None, **kwargs: Any) -> Trace:
        """Starts a trace. Use as ``with agent.trace(...) as trace:`` or ``async with``."""
        return Trace(self._client, name, self.info, **kwargs)

    def observe(
        self, name: Optional[str] = None, capture_input: bool = True, capture_output: bool = True
    ) -> Callable[[F], F]:
        """Decorator that runs a function (sync or async) as one trace of this agent."""

        def decorator(fn: F) -> F:
            trace_name = name or fn.__name__
            if inspect.iscoroutinefunction(fn):

                @functools.wraps(fn)
                async def async_wrapper(*args: Any, **kwargs: Any) -> Any:
                    with self.trace(
                        trace_name, input=_call_signature_input(fn, args, kwargs) if capture_input else None
                    ) as t:
                        result = await fn(*args, **kwargs)
                        if capture_output:
                            t.set_output(result)
                        return result

                return async_wrapper  # type: ignore[return-value]

            @functools.wraps(fn)
            def wrapper(*args: Any, **kwargs: Any) -> Any:
                with self.trace(
                    trace_name, input=_call_signature_input(fn, args, kwargs) if capture_input else None
                ) as t:
                    result = fn(*args, **kwargs)
                    if capture_output:
                        t.set_output(result)
                    return result

            return wrapper  # type: ignore[return-value]

        return decorator


class _SpanScope:
    """Context manager for ``pulse.span()``: a span in the active trace, or a one-span trace."""

    def __init__(self, client: AgentPulse, name: str, type: str, kwargs: Dict[str, Any]) -> None:
        self._client = client
        self._name = name
        self._type = type
        self._kwargs = kwargs
        self._trace: Optional[Trace] = None
        self.span: Optional[Span] = None

    def __enter__(self) -> Span:
        trace = self._client.current_trace()
        if trace is None:
            self._trace = Trace(self._client, self._name, None, root_span=False).__enter__()
            trace = self._trace
        self.span = trace.span(self._name, type=self._type, **self._kwargs).__enter__()
        return self.span

    def __exit__(self, exc_type: Any, exc: Optional[BaseException], tb: Any) -> None:
        assert self.span is not None
        self.span.__exit__(exc_type, exc, tb)
        if self._trace is not None:
            self._trace.__exit__(exc_type, exc, tb)

    async def __aenter__(self) -> Span:
        return self.__enter__()

    async def __aexit__(self, exc_type: Any, exc: Optional[BaseException], tb: Any) -> None:
        self.__exit__(exc_type, exc, tb)


class AgentPulse:
    """The AgentPulse client. Create one per process and reuse it.

    Args:
        api_key: Project API key. Defaults to ``AGENTPULSE_API_KEY``.
        endpoint: Base URL of your AgentPulse server. Defaults to ``AGENTPULSE_ENDPOINT``, then ``http://localhost:3000``.
        environment: Default agent environment. Defaults to ``AGENTPULSE_ENVIRONMENT``, then ``development``.
        enabled: Turn the SDK into a no-op when False. Defaults to True when an API key is present.
        capture_payloads: Send inputs and outputs. When False only timings, tokens, models and errors are sent.
        redact: Called with ``(value, field)`` for every input, output and metadata value before it is sent.
        flush_interval: Seconds between background sends.
        max_batch_size: Events per request (server maximum 500).
        max_queue_size: Events kept in memory while the server is unreachable; oldest are dropped first.
        timeout: Per-request timeout in seconds.
        max_retries: Retries for network errors, 429 and 5xx, with exponential backoff.
        on_error: Receives send failures. Defaults to a logged warning. The SDK never raises into your code.
        debug: Print retries.
    """

    def __init__(
        self,
        api_key: Optional[str] = None,
        endpoint: Optional[str] = None,
        environment: Optional[str] = None,
        enabled: Optional[bool] = None,
        capture_payloads: bool = True,
        redact: Optional[Callable[[Any, str], Any]] = None,
        flush_interval: float = 1.0,
        max_batch_size: int = 100,
        max_queue_size: int = 10_000,
        timeout: float = 10.0,
        max_retries: int = 3,
        on_error: Optional[Callable[[Exception], None]] = None,
        debug: bool = False,
        _sender: Optional[Callable[[str, bytes, Dict[str, str], float], int]] = None,
    ) -> None:
        global _atexit_installed
        api_key = api_key or env("AGENTPULSE_API_KEY")
        self.endpoint = endpoint or env("AGENTPULSE_ENDPOINT", "http://localhost:3000") or "http://localhost:3000"
        self.environment = (environment or env("AGENTPULSE_ENVIRONMENT", "development") or "development").lower()
        self.enabled = bool(api_key) if enabled is None else enabled
        self._capture_payloads = capture_payloads
        self._redact = redact
        self._on_error = on_error or (lambda e: logger.warning("%s", e))
        self._transport: Optional[Transport] = None
        if self.enabled and not api_key:
            self._on_error(RuntimeError("AgentPulse is enabled but no API key was given; set AGENTPULSE_API_KEY."))
        if self.enabled and api_key:
            self._transport = Transport(
                api_key=api_key,
                endpoint=self.endpoint,
                flush_interval=flush_interval,
                max_batch_size=min(max_batch_size, 500),
                max_queue_size=max_queue_size,
                timeout=timeout,
                max_retries=max_retries,
                on_error=self._on_error,
                debug=debug,
                sender=_sender,
            )
            _live_clients.add(self)
            with _atexit_lock:
                if not _atexit_installed:
                    atexit.register(_flush_all_at_exit)
                    _atexit_installed = True

    # Public API -----------------------------------------------------------
    def agent(
        self,
        name: str,
        framework: Optional[str] = None,
        model: Optional[str] = None,
        description: Optional[str] = None,
        environment: Optional[str] = None,
    ) -> Agent:
        """Declares an agent. Nothing is sent until it runs a trace."""
        return Agent(
            self,
            name,
            (environment or self.environment).lower(),
            framework=framework,
            model=model,
            description=description,
        )

    def trace(self, name: Optional[str] = None, **kwargs: Any) -> Trace:
        """Starts a trace that is not attributed to an agent."""
        kwargs.setdefault("root_span", False)
        return Trace(self, name, None, **kwargs)

    def span(self, name: str, type: str = "custom", **kwargs: Any) -> _SpanScope:
        """Context manager for a span in the active trace. Outside a trace it creates a one-span trace."""
        return _SpanScope(self, name, type, kwargs)

    def observe(
        self,
        name: Optional[str] = None,
        type: str = "function",
        capture_input: bool = True,
        capture_output: bool = True,
    ) -> Callable[[F], F]:
        """Decorator that records a function call (sync or async) as a span."""

        def decorator(fn: F) -> F:
            span_name = name or fn.__name__
            if inspect.iscoroutinefunction(fn):

                @functools.wraps(fn)
                async def async_wrapper(*args: Any, **kwargs: Any) -> Any:
                    with self.span(
                        span_name, type=type, input=_call_signature_input(fn, args, kwargs) if capture_input else None
                    ) as s:
                        result = await fn(*args, **kwargs)
                        if capture_output:
                            s.set_output(result)
                        return result

                return async_wrapper  # type: ignore[return-value]

            @functools.wraps(fn)
            def wrapper(*args: Any, **kwargs: Any) -> Any:
                with self.span(
                    span_name, type=type, input=_call_signature_input(fn, args, kwargs) if capture_input else None
                ) as s:
                    result = fn(*args, **kwargs)
                    if capture_output:
                        s.set_output(result)
                    return result

            return wrapper  # type: ignore[return-value]

        return decorator

    def current_trace(self) -> Optional[Trace]:
        ctx = _context.get()
        return ctx[0] if ctx else None

    def current_span(self) -> Optional[Span]:
        ctx = _context.get()
        return ctx[1] if ctx else None

    def flush(self, timeout: Optional[float] = 10.0) -> bool:
        """Sends everything queued. Returns False if the timeout passed first."""
        return self._transport.flush(timeout) if self._transport else True

    def shutdown(self, timeout: Optional[float] = 10.0) -> None:
        """Flushes and stops the background thread."""
        if self._transport:
            self._transport.shutdown(timeout)
        _live_clients.discard(self)

    # Internal ---------------------------------------------------------------
    def _emit(self, kind: str, body: Dict[str, Any]) -> None:
        if self._transport is not None:
            self._transport.enqueue({"type": kind, "body": body})

    def _payload(self, value: Any, field: str) -> Any:
        if not self._capture_payloads or value is None:
            return None
        data = to_serializable(value)
        return to_serializable(self._redact(data, field)) if self._redact else data

    def _metadata(self, value: Optional[Dict[str, Any]]) -> Union[Dict[str, Any], None, Any]:
        if not value:
            return None
        data = to_serializable(value)
        return to_serializable(self._redact(data, "metadata")) if self._redact else data
