"""Background batching transport. Uses only the standard library."""

from __future__ import annotations

import json
import random
import threading
import time
import urllib.error
import urllib.request
from collections import deque
from typing import Any, Callable, Deque, Dict, List, Optional

from ._version import SDK_NAME, __version__

Event = Dict[str, Any]


class SendError(Exception):
    def __init__(
        self, message: str, status: Optional[int] = None, retryable: bool = False, retry_after: Optional[float] = None
    ):
        super().__init__(message)
        self.status = status
        self.retryable = retryable
        self.retry_after = retry_after


class Transport:
    """Queues events and sends them from a daemon thread.

    Sending never raises into application code: failures are passed to
    ``on_error``.
    """

    def __init__(
        self,
        *,
        api_key: str,
        endpoint: str,
        flush_interval: float,
        max_batch_size: int,
        max_queue_size: int,
        timeout: float,
        max_retries: int,
        on_error: Callable[[Exception], None],
        debug: bool,
        sender: Optional[Callable[[str, bytes, Dict[str, str], float], int]] = None,
    ) -> None:
        self._url = endpoint.rstrip("/") + "/api/v1/ingest"
        self._api_key = api_key
        self._flush_interval = flush_interval
        self._max_batch = max_batch_size
        self._max_queue = max_queue_size
        self._timeout = timeout
        self._max_retries = max_retries
        self._on_error = on_error
        self._debug = debug
        self._sender = sender or self._urllib_send
        self._queue: Deque[Event] = deque()
        self._lock = threading.Lock()
        self._wake = threading.Event()
        self._idle = threading.Event()
        self._idle.set()
        self._stopped = False
        self._dropped = 0
        self._thread = threading.Thread(target=self._run, name="agentpulse-transport", daemon=True)
        self._thread.start()

    @property
    def pending(self) -> int:
        with self._lock:
            return len(self._queue)

    def enqueue(self, event: Event) -> None:
        with self._lock:
            if len(self._queue) >= self._max_queue:
                self._queue.popleft()
                self._dropped += 1
                if self._dropped == 1 or self._dropped % 1000 == 0:
                    self._on_error(
                        RuntimeError(
                            f"AgentPulse queue is full ({self._max_queue}); {self._dropped} events dropped so far"
                        )
                    )
            self._queue.append(event)
            self._idle.clear()
            full = len(self._queue) >= self._max_batch
        if full:
            self._wake.set()

    def flush(self, timeout: Optional[float] = None) -> bool:
        """Blocks until the queue is empty or ``timeout`` seconds pass. Returns True when drained."""
        self._wake.set()
        return self._idle.wait(timeout)

    def shutdown(self, timeout: Optional[float] = 10.0) -> None:
        self.flush(timeout)
        self._stopped = True
        self._wake.set()

    def _run(self) -> None:
        while not self._stopped:
            self._wake.wait(self._flush_interval)
            self._wake.clear()
            while True:
                with self._lock:
                    batch: List[Event] = [self._queue.popleft() for _ in range(min(self._max_batch, len(self._queue)))]
                if not batch:
                    break
                self._send_with_retry(batch)
            with self._lock:
                if not self._queue:
                    self._idle.set()

    def _send_with_retry(self, batch: List[Event]) -> None:
        body = json.dumps({"sdk": {"name": SDK_NAME, "version": __version__}, "batch": batch}, default=str).encode(
            "utf-8"
        )
        attempt = 0
        while True:
            try:
                self._send(body)
                return
            except SendError as e:
                if not e.retryable or attempt >= self._max_retries:
                    self._on_error(RuntimeError(f"AgentPulse dropped {len(batch)} events: {e}"))
                    return
                attempt += 1
                delay = (
                    e.retry_after
                    if e.retry_after is not None
                    else min(30.0, 0.5 * 2 ** (attempt - 1)) * (0.5 + random.random() / 2)
                )
                if self._debug:
                    print(f"[agentpulse] retry {attempt} in {delay:.2f}s: {e}")
                time.sleep(delay)

    def _send(self, body: bytes) -> None:
        headers = {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {self._api_key}",
            "User-Agent": f"{SDK_NAME}/{__version__}",
        }
        status = self._sender(self._url, body, headers, self._timeout)
        if 200 <= status < 300:
            return
        raise SendError(f"HTTP {status}", status=status, retryable=status == 429 or status >= 500)

    @staticmethod
    def _urllib_send(url: str, body: bytes, headers: Dict[str, str], timeout: float) -> int:
        request = urllib.request.Request(url, data=body, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:  # noqa: S310 (URL is configured by the user)
                return int(response.status)
        except urllib.error.HTTPError as e:
            retry_after = e.headers.get("Retry-After") if e.headers else None
            detail = ""
            try:
                detail = json.loads(e.read().decode("utf-8")).get("error", {}).get("message", "")
            except Exception:
                pass
            raise SendError(
                f"HTTP {e.code}{': ' + detail if detail else ''}",
                status=e.code,
                retryable=e.code == 429 or e.code >= 500,
                retry_after=float(retry_after) if retry_after and retry_after.isdigit() else None,
            ) from None
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            raise SendError(str(getattr(e, "reason", e)), retryable=True) from None
