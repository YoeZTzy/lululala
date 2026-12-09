"""Helper HTTP asinkron dengan timeout dan error terstruktur untuk ACL."""
from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Any, Dict, Optional

import httpx


@dataclass
class UpstreamError(Exception):
    service: str
    message: str
    status_code: Optional[int] = None
    is_timeout: bool = False
    is_network_error: bool = False

    def __str__(self) -> str:
        return f"[{self.service}] {self.message}"


async def request_json(
    client: httpx.AsyncClient,
    service: str,
    method: str,
    url: str,
    *,
    params: Optional[Dict[str, Any]] = None,
    headers: Optional[Dict[str, str]] = None,
    json_body: Optional[Dict[str, Any]] = None,
    timeout: float = 12.0,
) -> tuple[Any, int, int]:
    """Mengembalikan (data_json, status_code, latency_ms) atau melempar UpstreamError."""
    clean_params = {k: v for k, v in (params or {}).items() if v is not None and v != ""}
    req_headers = {"Accept": "application/json", **(headers or {})}
    started = time.perf_counter()
    try:
        resp = await client.request(
            method=method.upper(),
            url=url,
            params=clean_params or None,
            headers=req_headers,
            json=json_body,
            timeout=timeout,
        )
    except httpx.TimeoutException as exc:
        raise UpstreamError(
            service=service,
            message=f"Permintaan ke {service} melebihi batas waktu ({timeout:.0f} detik).",
            is_timeout=True,
            is_network_error=True,
        ) from exc
    except httpx.HTTPError as exc:
        raise UpstreamError(
            service=service,
            message=f"Gagal terhubung ke layanan {service}.",
            is_network_error=True,
        ) from exc

    latency_ms = int((time.perf_counter() - started) * 1000)

    if resp.status_code >= 400:
        detail = ""
        try:
            payload = resp.json()
            if isinstance(payload, dict):
                detail = str(payload.get("detail") or payload.get("message") or "")
        except ValueError:
            detail = ""
        msg = f"{service} merespons HTTP {resp.status_code}" + (f": {detail}" if detail else ".")
        raise UpstreamError(service=service, message=msg, status_code=resp.status_code)

    try:
        data = resp.json()
    except ValueError as exc:
        raise UpstreamError(
            service=service,
            message=f"Respons dari {service} bukan JSON yang valid.",
            status_code=resp.status_code,
        ) from exc

    return data, resp.status_code, latency_ms
