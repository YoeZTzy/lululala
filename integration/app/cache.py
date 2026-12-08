"""In-memory TTL cache dengan dukungan stale fallback saat upstream bermasalah."""
from __future__ import annotations

import copy
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Optional


@dataclass
class CacheEntry:
    value: Any
    expires_at: float
    cached_at: str


class TTLCache:
    """Cache sederhana berbasis memori untuk mengurangi beban STB mitra dan bertahan saat gangguan."""

    def __init__(self) -> None:
        self._store: dict[str, CacheEntry] = {}

    def get(self, key: str, *, allow_stale: bool = False) -> Optional[CacheEntry]:
        entry = self._store.get(key)
        if entry is None:
            return None
        if not allow_stale and time.monotonic() > entry.expires_at:
            return None
        return CacheEntry(
            value=copy.deepcopy(entry.value),
            expires_at=entry.expires_at,
            cached_at=entry.cached_at,
        )

    def set(self, key: str, value: Any, ttl_seconds: int) -> CacheEntry:
        entry = CacheEntry(
            value=copy.deepcopy(value),
            expires_at=time.monotonic() + max(1, ttl_seconds),
            cached_at=datetime.now(timezone.utc).isoformat(),
        )
        self._store[key] = entry
        return entry

    def clear(self) -> None:
        self._store.clear()
