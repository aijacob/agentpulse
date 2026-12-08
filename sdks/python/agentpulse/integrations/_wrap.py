"""Shared machinery for wrapping provider client methods as LLM spans."""

from __future__ import annotations

import functools
import inspect
from typing import TYPE_CHECKING, Any, Callable, Dict, Optional, Tuple

if TYPE_CHECKING:  # pragma: no cover
    from ..client import AgentPulse, Span

_WRAPPED = "__agentpulse_wrapped__"

Describe = Callable[[Dict[str, Any]], Tuple[Any, Dict[str, Any]]]
Extract = Callable[["Span", Any], None]
StreamFactory = Callable[[], Tuple[Callable[["Span", Any], None], Callable[["Span"], None]]]


class _SyncStream:
    """Proxies a sync stream and ends the span when it is exhausted, closed or fails."""

    def __init__(
        self, stream: Any, on_chunk: Callable[[Any], None], end: Callable[[Optional[BaseException]], None]
    ) -> None:
        self._stream = stream
        self._iter = iter(stream)
        self._on_chunk = on_chunk
        self._end = end
        self._done = False

    def _finish(self, error: Optional[BaseException] = None) -> None:
        if not self._done:
            self._done = True
            self._end(error)

    def __iter__(self) -> _SyncStream:
        return self

    def __next__(self) -> Any:
        try:
            chunk = next(self._iter)
        except StopIteration:
            self._finish()
            raise
        except BaseException as e:
            self._finish(e)
            raise
        self._on_chunk(chunk)
        return chunk

    def __enter__(self) -> _SyncStream:
        return self

    def __exit__(self, *exc: Any) -> None:
        self.close()

    def close(self) -> None:
        self._finish()
        close = getattr(self._stream, "close", None)
        if callable(close):
            close()

    def __getattr__(self, item: str) -> Any:
        return getattr(self._stream, item)


class _AsyncStream:
    """Proxies an async stream and ends the span when it is exhausted, closed or fails."""

    def __init__(
        self, stream: Any, on_chunk: Callable[[Any], None], end: Callable[[Optional[BaseException]], None]
    ) -> None:
        self._stream = stream
        self._iter = stream.__aiter__()
        self._on_chunk = on_chunk
        self._end = end
        self._done = False

    def _finish(self, error: Optional[BaseException] = None) -> None:
        if not self._done:
            self._done = True
            self._end(error)

    def __aiter__(self) -> _AsyncStream:
        return self

    async def __anext__(self) -> Any:
        try:
            chunk = await self._iter.__anext__()
        except StopAsyncIteration:
            self._finish()
            raise
        except BaseException as e:
            self._finish(e)
            raise
        self._on_chunk(chunk)
        return chunk

    async def __aenter__(self) -> _AsyncStream:
        return self

    async def __aexit__(self, *exc: Any) -> None:
        await self.close()

    async def close(self) -> None:
        self._finish()
        close = getattr(self._stream, "close", None)
        if callable(close):
            result = close()
            if inspect.isawaitable(result):
                await result

    def __getattr__(self, item: str) -> Any:
        return getattr(self._stream, item)


def wrap_method(
    pulse: AgentPulse,
    target: Any,
    method: str,
    span_name: str,
    provider: str,
    capture: bool,
    describe: Describe,
    extract: Extract,
    stream_factory: Optional[StreamFactory] = None,
) -> None:
    original = getattr(target, method, None) if target is not None else None
    if original is None or getattr(original, _WRAPPED, False):
        return

    def start(kwargs: Dict[str, Any]) -> Tuple[Span, Callable[[Optional[BaseException]], None]]:
        """Creates the span without making it the active span, so a stream that
        outlives this call never leaks context. Outside a trace, the call gets
        its own trace that ends with the span."""
        input_value, metadata = describe(kwargs)
        model = kwargs.get("model") if isinstance(kwargs.get("model"), str) else None
        options: Dict[str, Any] = dict(
            type="llm", input=input_value if capture else None, metadata=metadata, model=model, provider=provider
        )
        trace = pulse.current_trace()
        own_trace = None
        if trace is None:
            own_trace = pulse.trace(span_name)
            trace = own_trace
        span = trace.span(span_name, **options)

        def end(error: Optional[BaseException] = None) -> None:
            if span.ended:
                return
            if error is not None:
                span.set_error(error)
                if own_trace is not None:
                    own_trace.set_error(error)
            span.end()
            if own_trace is not None:
                own_trace.end()

        return span, end

    def finish_stream(
        span: Span, end: Callable[[Optional[BaseException]], None], on_finish: Callable[[Span], None]
    ) -> Callable[[Optional[BaseException]], None]:
        def done(error: Optional[BaseException]) -> None:
            if error is None:
                on_finish(span)
            end(error)

        return done

    if inspect.iscoroutinefunction(original):

        @functools.wraps(original)
        async def async_wrapper(*args: Any, **kwargs: Any) -> Any:
            span, end = start(kwargs)
            try:
                result = await original(*args, **kwargs)
            except BaseException as e:
                end(e)
                raise
            if kwargs.get("stream") and stream_factory and hasattr(result, "__aiter__"):
                on_chunk, on_finish = stream_factory()
                return _AsyncStream(result, lambda c: on_chunk(span, c), finish_stream(span, end, on_finish))
            try:
                extract(span, result)
            finally:
                end(None)
            return result

        setattr(async_wrapper, _WRAPPED, True)
        setattr(target, method, async_wrapper)
        return

    @functools.wraps(original)
    def wrapper(*args: Any, **kwargs: Any) -> Any:
        span, end = start(kwargs)
        try:
            result = original(*args, **kwargs)
        except BaseException as e:
            end(e)
            raise
        if kwargs.get("stream") and stream_factory and hasattr(result, "__iter__"):
            on_chunk, on_finish = stream_factory()
            return _SyncStream(result, lambda c: on_chunk(span, c), finish_stream(span, end, on_finish))
        try:
            extract(span, result)
        finally:
            end(None)
        return result

    setattr(wrapper, _WRAPPED, True)
    setattr(target, method, wrapper)


def get(obj: Any, key: str, default: Any = None) -> Any:
    """Reads an attribute or dict key, so both SDK objects and plain dicts work."""
    if obj is None:
        return default
    if isinstance(obj, dict):
        return obj.get(key, default)
    return getattr(obj, key, default)
