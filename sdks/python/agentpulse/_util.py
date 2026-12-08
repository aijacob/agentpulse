"""Internal helpers: IDs, timestamps, safe serialization and error capture."""

from __future__ import annotations

import dataclasses
import datetime as _dt
import os
import secrets
import time
import traceback
from typing import Any, Dict, Optional

MAX_DEPTH = 20


def new_trace_id() -> str:
    """32 hex characters, compatible with OpenTelemetry trace IDs."""
    return secrets.token_hex(16)


def new_span_id() -> str:
    """16 hex characters, compatible with OpenTelemetry span IDs."""
    return secrets.token_hex(8)


def now_ms() -> int:
    return int(time.time() * 1000)


def to_serializable(value: Any) -> Any:
    """Converts any object into JSON-encodable data. Never raises."""
    seen: set = set()

    def walk(v: Any, depth: int) -> Any:
        if v is None or isinstance(v, (bool, int, str)):
            return v
        if isinstance(v, float):
            return v if v == v and v not in (float("inf"), float("-inf")) else str(v)
        if depth > MAX_DEPTH:
            return "[MaxDepth]"
        if isinstance(v, (_dt.datetime, _dt.date)):
            return v.isoformat()
        if isinstance(v, BaseException):
            return {"name": type(v).__name__, "message": str(v)}
        if isinstance(v, (bytes, bytearray)):
            return f"[Binary {len(v)} bytes]"
        oid = id(v)
        if oid in seen:
            return "[Circular]"
        seen.add(oid)
        try:
            if isinstance(v, dict):
                return {str(k): walk(x, depth + 1) for k, x in v.items()}
            if isinstance(v, (list, tuple, set, frozenset)):
                return [walk(x, depth + 1) for x in v]
            # Pydantic v2 / v1 models (OpenAI, Anthropic, LangChain objects).
            for attr in ("model_dump", "dict"):
                fn = getattr(v, attr, None)
                if callable(fn):
                    try:
                        return walk(fn(), depth + 1)
                    except Exception:
                        pass
            if dataclasses.is_dataclass(v) and not isinstance(v, type):
                return walk(dataclasses.asdict(v), depth + 1)
            if hasattr(v, "__dict__") and not callable(v):
                return {k: walk(x, depth + 1) for k, x in vars(v).items() if not k.startswith("_")}
            return repr(v)[:2000]
        finally:
            seen.discard(oid)

    try:
        return walk(value, 0)
    except Exception:
        return "[Unserializable]"


def error_info(error: BaseException) -> Dict[str, Any]:
    stack = "".join(traceback.format_exception(type(error), error, error.__traceback__))
    return {"type": type(error).__name__, "message": str(error) or type(error).__name__, "stack": stack[-20000:]}


def env(name: str, default: Optional[str] = None) -> Optional[str]:
    value = os.environ.get(name)
    return value if value else default


def drop_none(d: Dict[str, Any]) -> Dict[str, Any]:
    return {k: v for k, v in d.items() if v is not None}
