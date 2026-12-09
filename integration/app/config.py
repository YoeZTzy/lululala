"""Konfigurasi layanan integrasi LintasSiaga dari environment / file .env."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def _clean_url(value: str, default: str) -> str:
    return (value or default).strip().rstrip("/")


@dataclass(frozen=True)
class Settings:
    integration_host: str
    integration_port: int

    lululala_base_url: str
    lululala_api_key: str
    lululala_internal_key: str

    setarasehat_base_url: str
    setarasehat_api_key: str

    jejaknusantara_base_url: str

    open_meteo_url: str
    bandung_lat: float
    bandung_lon: float

    http_timeout_seconds: float
    cache_ttl_seconds: int
    detail_cache_ttl_seconds: int


def load_settings() -> Settings:
    return Settings(
        integration_host=os.getenv("INTEGRATION_HOST", "0.0.0.0"),
        integration_port=int(os.getenv("INTEGRATION_PORT", "8001")),
        lululala_base_url=_clean_url(os.getenv("LULULALA_BASE_URL", ""), "https://lululala.stei.fun/api"),
        lululala_api_key=os.getenv("LULULALA_API_KEY", "").strip(),
        lululala_internal_key=os.getenv("LULULALA_INTERNAL_KEY", "").strip(),
        setarasehat_base_url=_clean_url(os.getenv("SETARASEHAT_BASE_URL", ""), "https://jinpachi.stei.fun/api"),
        setarasehat_api_key=os.getenv("SETARASEHAT_API_KEY", "").strip(),
        jejaknusantara_base_url=_clean_url(
            os.getenv("JEJAKNUSANTARA_BASE_URL", ""), "https://ozanfikrilagi.stei.fun/api"
        ),
        open_meteo_url=_clean_url(os.getenv("OPEN_METEO_URL", ""), "https://api.open-meteo.com/v1/forecast"),
        bandung_lat=float(os.getenv("BANDUNG_LAT", "-6.9175")),
        bandung_lon=float(os.getenv("BANDUNG_LON", "107.6191")),
        http_timeout_seconds=float(os.getenv("HTTP_TIMEOUT_SECONDS", "12.0")),
        cache_ttl_seconds=int(os.getenv("CACHE_TTL_SECONDS", "300")),
        detail_cache_ttl_seconds=int(os.getenv("DETAIL_CACHE_TTL_SECONDS", "1800")),
    )
