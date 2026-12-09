"""Entrypoint FastAPI Layanan Integrasi LintasSiaga (Tugas 3 II3160 TST)."""
from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Optional

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.cache import TTLCache
from app.clients.jejaknusantara import JejakNusantaraClient
from app.clients.lululala import LululalaClient
from app.clients.open_meteo import OpenMeteoClient
from app.clients.setarasehat import SetaraSehatClient
from app.config import Settings, load_settings
from app.routers.integration import router as integration_router
from app.services.orchestrator import IntegrationOrchestrator

API_DESCRIPTION = """
**Layanan Integrasi LintasSiaga (Tugas 3 — II3160 TST, Kelompok Lululala K01)** berperan sebagai
**Anti-Corruption Layer (ACL) + Orchestrator** yang berjalan **di luar STB Armbian** untuk
menggabungkan:

1. **Core Microservice LintasSiaga (Kelompok Lululala K01)** — risiko rute, titik rawan jalan, ringkasan cuaca & mobilitas Bandung.
2. **Mitra 1: SetaraSehat (Tema Health)** — direktori faskes, kesiapan real-time (`X-API-Key`), dan artikel medis.
3. **Mitra 2: JejakNusantara (Tema Tourism)** — katalog destinasi wisata, koordinat (*lazy-loaded* + cache), dan cerita budaya.
4. **API Publik Open-Meteo** — sinkronisasi curah hujan terkini Bandung ke Core LintasSiaga.

Setiap endpoint menerapkan **timeout per request eksternal**, **in-memory TTL cache**, dan
**graceful fallback** (`source_status: "live" | "cached" | "fallback"`) sehingga tidak crash (`500`)
ketika salah satu STB mitra sedang offline atau mengalami gangguan.
"""


def create_app(
    settings: Optional[Settings] = None,
    http_client: Optional[httpx.AsyncClient] = None,
) -> FastAPI:
    cfg = settings or load_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        owns_client = http_client is None
        client = http_client or httpx.AsyncClient(timeout=cfg.http_timeout_seconds)
        cache = TTLCache()
        app.state.settings = cfg
        app.state.cache = cache
        app.state.orchestrator = IntegrationOrchestrator(
            settings=cfg,
            cache=cache,
            lululala=LululalaClient(
                client, cfg.lululala_base_url, cfg.lululala_api_key, cfg.lululala_internal_key, cfg.http_timeout_seconds
            ),
            setarasehat=SetaraSehatClient(
                client, cfg.setarasehat_base_url, cfg.setarasehat_api_key, cfg.http_timeout_seconds
            ),
            jejaknusantara=JejakNusantaraClient(
                client, cfg.jejaknusantara_base_url, cfg.http_timeout_seconds
            ),
            open_meteo=OpenMeteoClient(client, cfg.open_meteo_url, cfg.http_timeout_seconds),
        )
        try:
            yield
        finally:
            if owns_client:
                await client.aclose()

    app = FastAPI(
        title="LintasSiaga Integration Service API (ACL + Orchestrator)",
        version="1.0.0",
        description=API_DESCRIPTION,
        docs_url="/integration/docs",
        redoc_url="/integration/redoc",
        openapi_url="/integration/openapi.json",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(integration_router)
    return app


app = create_app()
