"""ACL Client untuk Kelompok Mitra 2 — JejakNusantara (Tema Tourism)."""
from __future__ import annotations

from typing import Any, Dict, List, Optional

import httpx

from app.clients.base import request_json


class JejakNusantaraClient:
    def __init__(
        self,
        http: httpx.AsyncClient,
        base_url: str,
        timeout: float = 7.0,
    ) -> None:
        self._http = http
        self.base_url = base_url.rstrip("/")
        self._timeout = timeout

    async def health(self) -> tuple[Dict[str, Any], int, int]:
        return await request_json(
            self._http, "jejaknusantara", "GET", f"{self.base_url}/health", timeout=self._timeout
        )

    async def list_destinations(
        self,
        *,
        q: Optional[str] = None,
        region: Optional[str] = None,
        category: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        data, _, _ = await request_json(
            self._http,
            "jejaknusantara",
            "GET",
            f"{self.base_url}/destinations",
            params={"q": q, "region": region, "category": category},
            timeout=self._timeout,
        )
        return data if isinstance(data, list) else []

    async def get_destination(self, destination_id: str) -> Dict[str, Any]:
        data, _, _ = await request_json(
            self._http,
            "jejaknusantara",
            "GET",
            f"{self.base_url}/destinations/{destination_id}",
            timeout=self._timeout,
        )
        return data

    async def get_cultural_story(self, story_id: str) -> Dict[str, Any]:
        data, _, _ = await request_json(
            self._http,
            "jejaknusantara",
            "GET",
            f"{self.base_url}/cultural-stories/{story_id}",
            timeout=self._timeout,
        )
        return data
