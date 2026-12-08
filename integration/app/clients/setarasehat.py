"""ACL Client untuk Kelompok Mitra 1 — SetaraSehat (Tema Health)."""
from __future__ import annotations

from typing import Any, Dict, List, Optional

import httpx

from app.clients.base import UpstreamError, request_json


class SetaraSehatClient:
    def __init__(
        self,
        http: httpx.AsyncClient,
        base_url: str,
        api_key: str,
        timeout: float = 7.0,
    ) -> None:
        self._http = http
        self.base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._timeout = timeout

    @property
    def has_api_key(self) -> bool:
        return bool(self._api_key)

    async def health(self) -> tuple[Dict[str, Any], int, int]:
        return await request_json(
            self._http, "setarasehat", "GET", f"{self.base_url}/health", timeout=self._timeout
        )

    async def partner_check(self) -> Dict[str, Any]:
        if not self._api_key:
            raise UpstreamError(
                service="setarasehat",
                message="SETARASEHAT_API_KEY belum diisi.",
                status_code=401,
            )
        data, _, _ = await request_json(
            self._http,
            "setarasehat",
            "GET",
            f"{self.base_url}/auth/partner-check",
            headers={"X-API-Key": self._api_key},
            timeout=self._timeout,
        )
        return data

    async def list_facilities(
        self,
        *,
        bbox: Optional[str] = None,
        facility_type: Optional[str] = None,
        district: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        data, _, _ = await request_json(
            self._http,
            "setarasehat",
            "GET",
            f"{self.base_url}/facilities",
            params={"bbox": bbox, "type": facility_type, "district": district},
            timeout=self._timeout,
        )
        return data if isinstance(data, list) else []

    async def get_readiness(self, facility_id: str) -> Dict[str, Any]:
        if not self._api_key:
            raise UpstreamError(
                service="setarasehat",
                message="SETARASEHAT_API_KEY belum diisi; menggunakan kesiapan dasar faskes.",
                status_code=401,
            )
        data, _, _ = await request_json(
            self._http,
            "setarasehat",
            "GET",
            f"{self.base_url}/facilities/{facility_id}/readiness",
            headers={"X-API-Key": self._api_key},
            timeout=self._timeout,
        )
        return data

    async def list_articles(self, topic: Optional[str] = None) -> List[Dict[str, Any]]:
        data, _, _ = await request_json(
            self._http,
            "setarasehat",
            "GET",
            f"{self.base_url}/articles",
            params={"topic": topic},
            timeout=self._timeout,
        )
        return data if isinstance(data, list) else []
