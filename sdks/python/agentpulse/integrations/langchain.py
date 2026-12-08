"""LangChain integration.

    from agentpulse.integrations.langchain import AgentPulseCallbackHandler

    handler = AgentPulseCallbackHandler(pulse.agent("RAG bot", framework="langchain"))
    chain.invoke({"question": "..."}, config={"callbacks": [handler]})

Chains become agent and function spans, chat models and LLMs become LLM spans
(with token usage when the provider reports it), tools become tool spans and
retrievers become retrieval spans. Requires ``langchain-core``.
"""

from __future__ import annotations

import threading
from typing import TYPE_CHECKING, Any, Dict, List, Optional, Union
from uuid import UUID

try:
    from langchain_core.callbacks import BaseCallbackHandler
except ImportError as e:  # pragma: no cover
    raise ImportError(
        "The AgentPulse LangChain integration needs langchain-core: pip install 'agentpulse[langchain]'"
    ) from e

from .._util import to_serializable
from ._wrap import get

if TYPE_CHECKING:  # pragma: no cover
    from ..client import Agent, AgentPulse, Span, Trace


def _name(serialized: Optional[Dict[str, Any]], kwargs: Dict[str, Any], fallback: str) -> str:
    if kwargs.get("name"):
        return str(kwargs["name"])
    if serialized:
        if serialized.get("name"):
            return str(serialized["name"])
        ident = serialized.get("id")
        if isinstance(ident, list) and ident:
            return str(ident[-1])
    return fallback


class AgentPulseCallbackHandler(BaseCallbackHandler):
    """Sends LangChain runs to AgentPulse.

    Args:
        target: An ``Agent`` (top-level runs become traces of that agent) or an
            ``AgentPulse`` client (traces without an agent).
        capture_payloads: Record inputs and outputs. Default True.
    """

    raise_error = False

    def __init__(self, target: Union[Agent, AgentPulse], capture_payloads: bool = True) -> None:
        super().__init__()
        self._agent = target if hasattr(target, "info") else None
        self._pulse: AgentPulse = target._client if self._agent is not None else target  # type: ignore[union-attr,assignment]
        self._capture = capture_payloads
        self._spans: Dict[UUID, Span] = {}
        self._owned: Dict[UUID, Trace] = {}
        self._lock = threading.Lock()

    # Helpers ----------------------------------------------------------------
    def _start(
        self, run_id: UUID, parent_run_id: Optional[UUID], name: str, type: str, input: Any = None, **span_kwargs: Any
    ) -> None:
        with self._lock:
            parent = self._spans.get(parent_run_id) if parent_run_id else None
            trace: Optional[Trace]
            if parent is not None:
                trace = parent.trace
            else:
                trace = self._pulse.current_trace()
                parent = self._pulse.current_span()
                if trace is None:
                    trace = (
                        self._agent.trace(name, input=self._payload(input))
                        if self._agent
                        else self._pulse.trace(name, input=self._payload(input))
                    )
                    self._owned[run_id] = trace
                    parent = trace.root
            self._spans[run_id] = trace.span(name, type=type, parent=parent, input=self._payload(input), **span_kwargs)

    def _payload(self, value: Any) -> Any:
        return to_serializable(value) if self._capture else None

    def _end(self, run_id: UUID, output: Any = None, error: Optional[BaseException] = None) -> None:
        with self._lock:
            span = self._spans.pop(run_id, None)
            trace = self._owned.pop(run_id, None)
        if span is None:
            return
        if error is not None:
            span.set_error(error)
        elif output is not None and self._capture:
            span.set_output(to_serializable(output))
        span.end()
        if trace is not None:
            if error is not None:
                trace.set_error(error)
            elif output is not None and self._capture:
                trace.set_output(to_serializable(output))
            trace.end()

    # Chains -------------------------------------------------------------------
    def on_chain_start(
        self,
        serialized: Dict[str, Any],
        inputs: Any,
        *,
        run_id: UUID,
        parent_run_id: Optional[UUID] = None,
        **kwargs: Any,
    ) -> None:
        name = _name(serialized, kwargs, "chain")
        top_level = parent_run_id is None and self._pulse.current_trace() is None
        self._start(
            run_id,
            parent_run_id,
            name,
            "agent" if top_level else "function",
            inputs,
            metadata={"tags": kwargs.get("tags")} if kwargs.get("tags") else None,
        )

    def on_chain_end(self, outputs: Any, *, run_id: UUID, **kwargs: Any) -> None:
        self._end(run_id, outputs)

    def on_chain_error(self, error: BaseException, *, run_id: UUID, **kwargs: Any) -> None:
        self._end(run_id, error=error)

    # Models -------------------------------------------------------------------
    def _model_kwargs(self, serialized: Optional[Dict[str, Any]], kwargs: Dict[str, Any]) -> Dict[str, Any]:
        params = kwargs.get("invocation_params") or {}
        metadata = kwargs.get("metadata") or {}
        model = params.get("model") or params.get("model_name") or metadata.get("ls_model_name")
        provider = metadata.get("ls_provider") or params.get("_type")
        extra = {k: params[k] for k in ("temperature", "max_tokens") if params.get(k) is not None}
        return {"model": model, "provider": provider, "metadata": extra or None}

    def on_chat_model_start(
        self,
        serialized: Dict[str, Any],
        messages: List[List[Any]],
        *,
        run_id: UUID,
        parent_run_id: Optional[UUID] = None,
        **kwargs: Any,
    ) -> None:
        self._start(
            run_id,
            parent_run_id,
            _name(serialized, kwargs, "chat_model"),
            "llm",
            messages,
            **self._model_kwargs(serialized, kwargs),
        )

    def on_llm_start(
        self,
        serialized: Dict[str, Any],
        prompts: List[str],
        *,
        run_id: UUID,
        parent_run_id: Optional[UUID] = None,
        **kwargs: Any,
    ) -> None:
        self._start(
            run_id,
            parent_run_id,
            _name(serialized, kwargs, "llm"),
            "llm",
            prompts,
            **self._model_kwargs(serialized, kwargs),
        )

    def on_llm_end(self, response: Any, *, run_id: UUID, **kwargs: Any) -> None:
        with self._lock:
            span = self._spans.get(run_id)
        if span is not None:
            llm_output = get(response, "llm_output") or {}
            usage = llm_output.get("token_usage") or llm_output.get("usage")
            generations = get(response, "generations") or []
            first = generations[0][0] if generations and generations[0] else None
            message = get(first, "message")
            usage_metadata = get(message, "usage_metadata")
            if usage_metadata:
                span.set_usage(
                    get(usage_metadata, "input_tokens"),
                    get(usage_metadata, "output_tokens"),
                    get(usage_metadata, "total_tokens"),
                )
            elif usage:
                span.set_usage(
                    get(usage, "prompt_tokens", get(usage, "input_tokens")),
                    get(usage, "completion_tokens", get(usage, "output_tokens")),
                    get(usage, "total_tokens"),
                )
            model = (
                llm_output.get("model_name")
                or llm_output.get("model")
                or get(get(message, "response_metadata") or {}, "model_name")
            )
            if model:
                span.set_model(model)
            output = [get(g, "message") or get(g, "text") for batch in generations for g in batch]
            self._end(run_id, output)

    def on_llm_error(self, error: BaseException, *, run_id: UUID, **kwargs: Any) -> None:
        self._end(run_id, error=error)

    # Tools and retrievers ---------------------------------------------------
    def on_tool_start(
        self,
        serialized: Dict[str, Any],
        input_str: str,
        *,
        run_id: UUID,
        parent_run_id: Optional[UUID] = None,
        **kwargs: Any,
    ) -> None:
        self._start(run_id, parent_run_id, _name(serialized, kwargs, "tool"), "tool", kwargs.get("inputs") or input_str)

    def on_tool_end(self, output: Any, *, run_id: UUID, **kwargs: Any) -> None:
        self._end(run_id, output)

    def on_tool_error(self, error: BaseException, *, run_id: UUID, **kwargs: Any) -> None:
        self._end(run_id, error=error)

    def on_retriever_start(
        self,
        serialized: Dict[str, Any],
        query: str,
        *,
        run_id: UUID,
        parent_run_id: Optional[UUID] = None,
        **kwargs: Any,
    ) -> None:
        self._start(run_id, parent_run_id, _name(serialized, kwargs, "retriever"), "retrieval", query)

    def on_retriever_end(self, documents: Any, *, run_id: UUID, **kwargs: Any) -> None:
        docs = [
            {"content": str(get(d, "page_content", ""))[:2000], "metadata": get(d, "metadata")}
            for d in (documents or [])
        ]
        self._end(run_id, docs)

    def on_retriever_error(self, error: BaseException, *, run_id: UUID, **kwargs: Any) -> None:
        self._end(run_id, error=error)
