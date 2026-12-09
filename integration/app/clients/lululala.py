"""ACL Client untuk Core Microservice LintasSiaga (Kelompok Lululala K01)."""
from __future__ import annotations

from typing import Any, Dict, Optional

import httpx

from app.clients.base import UpstreamError, request_json


class LululalaClient:
    def __init__(
        self,
        http: httpx.AsyncClient,
        base_url: str,
        api_key: str,
        internal_key: str,
        timeout: float = 7.0,
    ) -> None:
        self._http = http
        self.base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._internal_key = internal_key
        self._timeout = timeout

    def _partner_headers(self) -> Dict[str, str]:
        return {"X-API-Key": self._api_key} if self._api_key else {}

    async def health(self) -> tuple[Dict[str, Any], int, int]:
        return await request_json(
            self._http, "lululala", "GET", f"{self.base_url}/health", timeout=self._timeout
        )

    async def summary(self) -> Dict[str, Any]:
        data, _, _ = await request_json(
            self._http,
            "lululala",
            "GET",
            f"{self.base_url}/summary",
            headers=self._partner_headers(),
            timeout=self._timeout,
        )
        return data

    async def hazards(self, bbox: Optional[str] = None) -> Dict[str, Any]:
        data, _, _ = await request_json(
            self._http,
            "lululala",
            "GET",
            f"{self.base_url}/hazards",
            params={"bbox": bbox},
            headers=self._partner_headers(),
            timeout=self._timeout,
        )
        return data

    async def route_risk(self, from_lat: float, from_lon: float, to_lat: float, to_lon: float) -> Dict[str, Any]:
        if not self._api_key:
            raise UpstreamError(
                service="lululala",
                message="LULULALA_API_KEY belum diisi pada konfigurasi layanan integrasi.",
                status_code=401,
            )
        data, _, _ = await request_json(
            self._http,
            "lululala",
            "GET",
            f"{self.base_url}/route-risk",
            params={"from": f"{from_lat},{from_lon}", "to": f"{to_lat},{to_lon}"},
            headers={"X-API-Key": self._api_key},
            timeout=self._timeout,
        )
        return data

    async def ingest_weather(self, rain_mm: float) -> Dict[str, Any]:
        if not self._internal_key:
            raise UpstreamError(
                service="lululala",
                message="LULULALA_INTERNAL_KEY belum diisi pada konfigurasi layanan integrasi.",
                status_code=401,
            )
        data, _, _ = await request_json(
            self._http,
            "lululala",
            "POST",
            f"{self.base_url}/internal/weather",
            headers={"X-Internal-Key": self._internal_key},
            json_body={"rain_mm": rain_mm},
            timeout=self._timeout,
        )
        return data
