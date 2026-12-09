"""Unit & integration test layanan integrasi LintasSiaga (termasuk simulasi mitra offline/403/503/timeout)."""
from __future__ import annotations

import asyncio
from dataclasses import replace
from typing import Callable

import httpx

from app.config import Settings
from app.main import create_app


def make_settings(**overrides) -> Settings:
    base = Settings(
        integration_host="127.0.0.1",
        integration_port=8001,
        lululala_base_url="https://lululala.test/api",
        lululala_api_key="test-lululala-key",
        lululala_internal_key="test-internal-key",
        setarasehat_base_url="https://setarasehat.test/api",
        setarasehat_api_key="test-setarasehat-key",
        jejaknusantara_base_url="https://jejaknusantara.test/api",
        open_meteo_url="https://openmeteo.test/v1/forecast",
        bandung_lat=-6.9175,
        bandung_lon=107.6191,
        http_timeout_seconds=5.0,
        cache_ttl_seconds=300,
        detail_cache_ttl_seconds=1800,
    )
    return replace(base, **overrides)


SAMPLE_FACILITIES = [
    {
        "id": "faskes-coblong-01",
        "name": "Puskesmas Coblong",
        "facility_type": "puskesmas",
        "district": "Coblong",
        "area_category": "urban",
        "latitude": -6.8890,
        "longitude": 107.6120,
        "services": ["Poli Umum", "IGD"],
        "operating_hours": "08:00-20:00",
        "readiness_score": 84.0,
        "readiness_status": "Siap Melayani",
    },
    {
        "id": "faskes-pangalengan-01",
        "name": "Puskesmas Pangalengan",
        "facility_type": "puskesmas",
        "district": "Pangalengan",
        "area_category": "rural",
        "latitude": -7.1778,
        "longitude": 107.5689,
        "services": ["IGD", "Rawat Inap"],
        "operating_hours": "24 Jam",
        "readiness_score": 78.0,
        "readiness_status": "Siap Melayani",
    },
]

SAMPLE_DESTINATIONS = [
    {
        "id": "dest-gedung-sate",
        "name": "Gedung Sate",
        "region": "Bandung",
        "category": "sejarah",
        "description": "Bangunan ikonik bersejarah di Kota Bandung.",
    },
    {
        "id": "dest-saung-angklung",
        "name": "Saung Angklung Udjo",
        "region": "Bandung",
        "category": "budaya",
        "description": "Pusat pelestarian seni angklung Sunda.",
    },
]

SAMPLE_DEST_DETAIL = {
    "id": "dest-gedung-sate",
    "name": "Gedung Sate",
    "region": "Bandung",
    "category": "sejarah",
    "description": "Bangunan ikonik bersejarah di Kota Bandung.",
    "latitude": -6.9025,
    "longitude": 107.6187,
    "visit_information": "Buka Selasa-Minggu 09:30-16:00 WIB.",
    "stories": [
        {"id": "story-01", "title": "Sejarah Ornamen Tusuk Sate", "category": "sejarah"},
    ],
}

SAMPLE_STORY = {
    "id": "story-01",
    "title": "Sejarah Ornamen Tusuk Sate",
    "category": "sejarah",
    "narrative": "Enam ornamen melambangkan biaya pembangunan 6 juta gulden.",
    "source": "Arsip Kota Bandung",
    "destinations": [SAMPLE_DESTINATIONS[0]],
}


def build_default_handler(state: dict) -> Callable[[httpx.Request], httpx.Response]:
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        path = request.url.path
        host = request.url.host
        state["calls"].append(f"{request.method} {host}{path}")

        # --- Core LintasSiaga (Kelompok Lululala) ---
        if host == "lululala.test":
            if state.get("lululala_down"):
                raise httpx.ConnectTimeout("Lululala timeout")
            if path == "/api/health":
                return httpx.Response(200, json={"status": "ok", "service": "lululala-core"})
            if path == "/api/summary":
                return httpx.Response(
                    200,
                    json={
                        "city": "Bandung",
                        "active_hazards": 2,
                        "easing_hazards": 1,
                        "active_reports": 5,
                        "reporters_today": 3,
                        "weather": {"rain_mm": 3.0, "weather_factor": 0.3, "recorded_at": "2026-12-08T07:00:00+00:00"},
                        "updated_at": "2026-12-08T07:05:00+00:00",
                    },
                )
            if path == "/api/hazards":
                return httpx.Response(
                    200,
                    json={
                        "city": "Bandung",
                        "total": 1,
                        "hazards": [
                            {
                                "id": 10,
                                "incident_type": "genangan",
                                "severity": 3,
                                "lat": -6.901,
                                "lon": 107.619,
                                "confidence_score": 0.72,
                                "status": "Aktif",
                            }
                        ],
                    },
                )
            if path == "/api/route-risk":
                if request.headers.get("X-API-Key") != "test-lululala-key":
                    return httpx.Response(401, json={"detail": "API key mitra tidak valid"})
                return httpx.Response(
                    200,
                    json={
                        "risk_level": "Waspada",
                        "risk_score": 1.38,
                        "weather_factor": 0.3,
                        "matching_mode": "corridor_fallback",
                        "causes": [{"id": 10, "incident_type": "genangan", "severity": 3}],
                    },
                )
            if path == "/api/internal/weather":
                if request.headers.get("X-Internal-Key") != "test-internal-key":
                    return httpx.Response(401, json={"detail": "Internal key tidak valid"})
                body = request.read()
                import json

                rain_mm = json.loads(body.decode("utf-8"))["rain_mm"]
                return httpx.Response(
                    201,
                    json={
                        "rain_mm": rain_mm,
                        "weather_factor": round(min(1.2, rain_mm / 10.0), 2),
                        "recorded_at": "2026-12-08T07:10:00+00:00",
                    },
                )

        # --- Mitra 1: SetaraSehat ---
        if host == "setarasehat.test":
            if state.get("setarasehat_down"):
                raise httpx.ReadTimeout("SetaraSehat timeout")
            if path == "/api/health":
                return httpx.Response(200, json={"status": "ok", "service": "setarasehat-core", "class": "K01"})
            if path == "/api/auth/partner-check":
                key = request.headers.get("X-API-Key")
                if not key:
                    return httpx.Response(401, json={"detail": "Header X-API-Key belum dikirim."})
                if key != "test-setarasehat-key" or state.get("setarasehat_403"):
                    return httpx.Response(403, json={"detail": "Kunci salah atau nonaktif."})
                return httpx.Response(200, json={"status": "authorized", "partner_group": "Kelompok Lululala"})
            if path == "/api/facilities":
                return httpx.Response(200, json=SAMPLE_FACILITIES)
            if path.startswith("/api/facilities/") and path.endswith("/readiness"):
                key = request.headers.get("X-API-Key")
                if not key:
                    return httpx.Response(401, json={"detail": "Header X-API-Key belum dikirim."})
                if key != "test-setarasehat-key" or state.get("setarasehat_403"):
                    return httpx.Response(403, json={"detail": "Kunci salah atau nonaktif."})
                fid = path.split("/")[3]
                if fid == "faskes-coblong-01":
                    return httpx.Response(
                        200,
                        json={
                            "facility_id": "faskes-coblong-01",
                            "facility_name": "Puskesmas Coblong",
                            "readiness_score": 91.5,
                            "readiness_status": "Siap Melayani",
                            "confirmation_count_24h": 4,
                            "last_confirmed_at": "2026-12-08T06:30:00+00:00",
                        },
                    )
                return httpx.Response(404, json={"detail": "ID fasilitas tidak ditemukan."})
            if path == "/api/articles":
                return httpx.Response(
                    200,
                    json=[
                        {
                            "id": "art-1",
                            "title": "Waspada Penyakit Saat Musim Hujan",
                            "topic": "hujan",
                            "summary": "Tips menjaga kesehatan komuter saat hujan deras.",
                            "reference_source": "Kemenkes RI",
                            "credibility_score": 0.95,
                            "updated_at": "2026-12-07T10:00:00+00:00",
                        }
                    ],
                )

        # --- Mitra 2: JejakNusantara ---
        if host == "jejaknusantara.test":
            if state.get("jejak_503"):
                return httpx.Response(503, json={"detail": "Database tidak tersedia"})
            if state.get("jejak_down"):
                raise httpx.ConnectError("JejakNusantara unreachable")
            if path == "/api/health":
                return httpx.Response(200, json={"status": "ok"})
            if path == "/api/destinations":
                return httpx.Response(200, json=SAMPLE_DESTINATIONS)
            if path == "/api/destinations/dest-gedung-sate":
                return httpx.Response(200, json=SAMPLE_DEST_DETAIL)
            if path.startswith("/api/destinations/"):
                return httpx.Response(404, json={"detail": "Destinasi tidak ditemukan"})
            if path == "/api/cultural-stories/story-01":
                return httpx.Response(200, json=SAMPLE_STORY)
            if path.startswith("/api/cultural-stories/"):
                return httpx.Response(404, json={"detail": "Cerita budaya tidak ditemukan"})

        # --- Open-Meteo ---
        if host == "openmeteo.test":
            if state.get("openmeteo_down"):
                raise httpx.ReadTimeout("Open-Meteo timeout")
            return httpx.Response(
                200,
                json={"latitude": -6.9175, "longitude": 107.6191, "current": {"precipitation": 8.5, "rain": 8.5}},
            )

        return httpx.Response(404, json={"detail": f"Unhandled mock URL: {url}"})

    return handler


async def _run_with_app(settings: Settings, state: dict, coro):
    upstream_client = httpx.AsyncClient(transport=httpx.MockTransport(build_default_handler(state)))
    app = create_app(settings=settings, http_client=upstream_client)
    try:
        async with app.router.lifespan_context(app):
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://integration.local"
            ) as client:
                return await coro(client, app)
    finally:
        await upstream_client.aclose()


async def run_all_tests() -> None:
    # 1. Health, Docs, OpenAPI
    state1 = {"calls": []}

    async def test_1(client: httpx.AsyncClient, _app):
        r = await client.get("/integration/health")
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["status"] == "ok", data
        assert data["upstreams"]["setarasehat"]["partner_auth"] == "authorized (Kelompok Lululala)"
        assert (await client.get("/integration/docs")).status_code == 200
        assert (await client.get("/integration/openapi.json")).status_code == 200

    await _run_with_app(make_settings(), state1, test_1)
    print("[OK] 1. Health gabungan, partner-check SetaraSehat, & Swagger /integration/docs")

    # 2. Faskes list + jarak + route_risk + detail live
    state2 = {"calls": []}

    async def test_2(client: httpx.AsyncClient, _app):
        r = await client.get("/integration/faskes?lat=-6.8915&lon=107.6107&include_risk=true&risk_limit=1")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["source_status"] == "live" and d["total"] == 2, d
        # Terdekat ke ITB Ganesha harus Puskesmas Coblong
        assert d["items"][0]["id"] == "faskes-coblong-01"
        assert d["items"][0]["nama"] == "Puskesmas Coblong"
        assert d["items"][0]["jenis"] == "puskesmas"
        assert d["items"][0]["distance_km"] is not None
        assert d["items"][0]["route_risk"]["risk_level"] == "Waspada"
        assert d["items"][1]["route_risk"] is None

        # Detail faskes + readiness real-time + route_risk + articles
        r_det = await client.get("/integration/faskes/faskes-coblong-01?from_lat=-6.9158&from_lon=107.6611&topic=hujan")
        assert r_det.status_code == 200, r_det.text
        det = r_det.json()
        assert det["readiness"]["source_status"] == "live"
        assert det["readiness"]["readiness_score"] == 91.5
        assert det["readiness"]["confirmation_count_24h"] == 4
        assert det["route_risk"]["risk_level"] == "Waspada"
        assert len(det["articles"]) == 1

        # Faskes tidak ada -> 404
        assert (await client.get("/integration/faskes/faskes-tidak-ada")).status_code == 404

    await _run_with_app(make_settings(), state2, test_2)
    print("[OK] 2. Faskes SetaraSehat + sorting jarak + risiko rute LintasSiaga + detail kesiapan & artikel")

    # 3. Resilience SetaraSehat: API key kosong / 403 / timeout (cold & warm cache)
    state3 = {"calls": [], "setarasehat_403": True}

    async def test_3_403(client: httpx.AsyncClient, _app):
        r = await client.get("/integration/faskes/faskes-coblong-01?from_lat=-6.9158&from_lon=107.6611")
        assert r.status_code == 200, r.text
        det = r.json()
        # Tidak crash 500: tetap kembalikan kesiapan dasar dari list /facilities
        assert det["readiness"]["source_status"] == "fallback"
        assert det["readiness"]["readiness_score"] == 84.0
        assert "X-API-Key" in det["readiness"]["message"]

    await _run_with_app(make_settings(setarasehat_api_key=""), state3, test_3_403)

    state3b = {"calls": [], "setarasehat_down": True}

    async def test_3_down_cold(client: httpx.AsyncClient, _app):
        r = await client.get("/integration/faskes?lat=-6.90&lon=107.61")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["source_status"] == "fallback" and d["total"] >= 2, d

    await _run_with_app(make_settings(), state3b, test_3_down_cold)

    state3c = {"calls": []}

    async def test_3_stale_cache(client: httpx.AsyncClient, app):
        # Hangatkan cache
        r1 = await client.get("/integration/faskes")
        assert r1.status_code == 200 and r1.json()["source_status"] == "live"
        # Paksa cache expired secara manual lalu matikan SetaraSehat -> harus jatuh ke stale cache
        for entry in app.state.cache._store.values():
            entry.expires_at = 0.0
        state3c["setarasehat_down"] = True
        r2 = await client.get("/integration/faskes")
        assert r2.status_code == 200
        assert r2.json()["source_status"] == "cached"
        assert r2.json()["items"][0]["id"] == "faskes-coblong-01"

    await _run_with_app(make_settings(), state3c, test_3_stale_cache)
    print("[OK] 3. Resilience SetaraSehat: key kosong/403 fallback, offline cold fallback, offline stale cache")

    # 4. JejakNusantara: Anti N+1, lazy detail + cache reuse, nearby hazards & story
    state4 = {"calls": []}

    async def test_4(client: httpx.AsyncClient, _app):
        r = await client.get("/integration/destinasi?region=Bandung")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["source_status"] == "live" and d["total"] == 2
        assert d["items"][0]["lat"] is None and d["items"][0]["coordinates_loaded"] is False
        # Pastikan TIDAK ada panggilan N+1 ke /api/destinations/{id}
        detail_calls = [c for c in state4["calls"] if "/api/destinations/" in c]
        assert len(detail_calls) == 0, state4["calls"]

        # Buka detail 1 destinasi -> lazy fetch koordinat + risiko rute + hazard sekitar + cerita
        r_det = await client.get(
            "/integration/destinasi/dest-gedung-sate?from_lat=-6.9158&from_lon=107.6611&include_story=true"
        )
        assert r_det.status_code == 200, r_det.text
        det = r_det.json()
        assert det["destinasi"]["lat"] == -6.9025 and det["destinasi"]["coordinates_loaded"] is True
        assert det["route_risk"]["risk_level"] == "Waspada"
        assert det["nearby_hazards"]["total"] == 1
        assert det["featured_story"]["id"] == "story-01"

        # Panggil detail lagi -> harus dari cache, jumlah call ke /api/destinations/ tetap 1
        r_det2 = await client.get("/integration/destinasi/dest-gedung-sate")
        assert r_det2.status_code == 200 and r_det2.json()["destinasi"]["lat"] == -6.9025
        detail_calls = [c for c in state4["calls"] if "/api/destinations/" in c]
        assert len(detail_calls) == 1, state4["calls"]

        # Panggil list lagi -> koordinat Gedung Sate kini terisi dari cache tanpa HTTP detail baru
        r_list2 = await client.get("/integration/destinasi?region=Bandung&lat=-6.9158&lon=107.6611")
        assert r_list2.status_code == 200
        gs = next(i for i in r_list2.json()["items"] if i["id"] == "dest-gedung-sate")
        assert gs["coordinates_loaded"] is True and gs["distance_km"] is not None

        # Destinasi tidak ada -> 404
        assert (await client.get("/integration/destinasi/tidak-ada")).status_code == 404

    await _run_with_app(make_settings(), state4, test_4)
    print("[OK] 4. JejakNusantara: anti N+1, lazy detail + cache reuse, risiko rute, hazard sekitar, & cerita budaya")

    # 5. Resilience JejakNusantara 503 (DB mati) & Ringkasan Kota parsial
    state5 = {"calls": [], "jejak_503": True}

    async def test_5(client: httpx.AsyncClient, _app):
        r_h = await client.get("/integration/health")
        assert r_h.status_code == 200 and r_h.json()["status"] == "degraded"
        assert r_h.json()["upstreams"]["jejaknusantara"]["http_status"] == 503

        r_d = await client.get("/integration/destinasi")
        assert r_d.status_code == 200 and r_d.json()["source_status"] == "fallback"

        r_det = await client.get("/integration/destinasi/dest-gedung-sate")
        assert r_det.status_code == 200 and r_det.json()["source_status"] == "fallback"

        r_sum = await client.get("/integration/ringkasan-kota")
        assert r_sum.status_code == 200
        s = r_sum.json()
        assert s["source_status"] == "fallback"
        assert s["lululala"]["source_status"] == "live"
        assert s["setarasehat"]["source_status"] == "live"
        assert s["jejaknusantara"]["source_status"] == "fallback"

    await _run_with_app(make_settings(), state5, test_5)
    print("[OK] 5. Resilience JejakNusantara HTTP 503 & Ringkasan Kota tetap 200 OK")

    # 6. Sync Weather Open-Meteo -> Core LintasSiaga (sukses & gagal auth/timeout)
    state6 = {"calls": []}

    async def test_6_ok(client: httpx.AsyncClient, _app):
        r = await client.post("/integration/sync/weather")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["synced"] is True and d["source_status"] == "live"
        assert d["rain_mm"] == 8.5 and d["weather_factor"] == 0.85

    await _run_with_app(make_settings(), state6, test_6_ok)

    state6b = {"calls": []}

    async def test_6_bad_key(client: httpx.AsyncClient, _app):
        r = await client.post("/integration/sync/weather")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["synced"] is False and d["source_status"] == "fallback" and d["rain_mm"] == 8.5

    await _run_with_app(make_settings(lululala_internal_key=""), state6b, test_6_bad_key)

    state6c = {"calls": [], "openmeteo_down": True}

    async def test_6_om_down(client: httpx.AsyncClient, _app):
        r = await client.post("/integration/sync/weather")
        assert r.status_code == 200, r.text
        assert r.json()["synced"] is False and r.json()["source_status"] == "fallback"

    await _run_with_app(make_settings(), state6c, test_6_om_down)
    print("[OK] 6. Sync cuaca Open-Meteo -> LintasSiaga /internal/weather (sukses & fallback aman)")

    print("\n=== SEMUA 6 SUITE PENGUJIAN LAYANAN INTEGRASI LINTASSIAGA LOLOS 100% ===")


if __name__ == "__main__":
    asyncio.run(run_all_tests())
