"""ACL Client untuk API Publik Open-Meteo (curah hujan terkini Kota Bandung)."""
from __future__ import annotations

import httpx

from app.clients.base import UpstreamError, request_json


class OpenMeteoClient:
    def __init__(self, http: httpx.AsyncClient, base_url: str, timeout: float = 7.0) -> None:
        self._http = http
        self.base_url = base_url.rstrip("/")
        self._timeout = timeout

    async def current_rain_mm(self, lat: float, lon: float) -> float:
        data, _, _ = await request_json(
            self._http,
            "open-meteo",
            "GET",
            self.base_url,
            params={
                "latitude": lat,
                "longitude": lon,
                "current": "precipitation,rain",
                "timezone": "Asia/Jakarta",
            },
            timeout=self._timeout,
        )
        current = data.get("current") if isinstance(data, dict) else None
        if not isinstance(current, dict):
            raise UpstreamError(service="open-meteo", message="Format data cuaca Open-Meteo tidak dikenali.")
        rain_val = current.get("precipitation")
        if rain_val is None:
            rain_val = current.get("rain", 0.0)
        try:
            return round(max(0.0, float(rain_val)), 2)
        except (TypeError, ValueError) as exc:
            raise UpstreamError(service="open-meteo", message="Nilai curah hujan Open-Meteo tidak valid.") from exc
