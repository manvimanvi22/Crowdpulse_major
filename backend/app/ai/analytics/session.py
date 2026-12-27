"""What the Analytics page is allowed to show.

* Saved analyses from before the backend started are hidden, so every start is fresh.
* "Clear analytics" hides everything so far. Saved clips and reports are not deleted.
* Live camera windows are kept in memory, so a camera feeds the same chart and ranking.
"""

from __future__ import annotations

import threading
import time
from collections import deque
from datetime import datetime, timezone
from types import SimpleNamespace

_lock = threading.Lock()
_cutoff = datetime.now(timezone.utc)

LIVE_ID = "live"
MAX_WINDOWS = 60


def cutoff() -> datetime:
    return _cutoff


def as_utc(dt: datetime) -> datetime:
    """The database returns times without a zone. They are always UTC."""
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def is_visible(created_at: datetime | None) -> bool:
    return created_at is not None and as_utc(created_at) >= _cutoff


class LiveFeed:
    """The newest analysed windows of the camera that is running now."""

    def __init__(self) -> None:
        self.label = ""
        self.started = 0.0
        self.updated = 0.0
        self.windows: deque = deque(maxlen=MAX_WINDOWS)
        self.axis_end = 0.0

    def add(self, label: str, window: dict) -> None:
        timeline = window.get("timeline") or []
        if not timeline:
            return
        with _lock:
            if label != self.label:
                self.label, self.started = label, time.time()
                self.windows.clear()
                self.axis_end = 0.0
            end = float(window.get("analysed_at") or time.time()) - self.started
            last = max(float(p.get("time_sec") or 0) for p in timeline)
            run = SimpleNamespace(
                backend=window.get("backend") or "",
                summary={"zone_summary": window.get("zone_summary") or {}, "risk_by_zone": window.get("risk_by_zone") or {}},
                timeline=timeline,
            )
            # keep the time axis moving forward, even when two windows were analysed close together
            offset = max(0.0, end - last, self.axis_end)
            self.axis_end = offset + last + 0.5
            self.windows.append((offset, run))
            self.updated = time.time()

    def clear(self) -> None:
        with _lock:
            self.label, self.started, self.updated, self.axis_end = "", 0.0, 0.0, 0.0
            self.windows.clear()

    def snapshot(self) -> list[tuple[float, SimpleNamespace]]:
        with _lock:
            return list(self.windows)

    def has_data(self) -> bool:
        return bool(self.windows)


live_feed = LiveFeed()


def clear_all() -> None:
    global _cutoff
    _cutoff = datetime.now(timezone.utc)
    live_feed.clear()
