"""Orchestrator gabungan lintas layanan dengan cache TTL, lazy-load, dan fallback aman."""
from __future__ import annotations

import asyncio
import math
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import HTTPException

from app.cache import TTLCache
from app.clients.base import UpstreamError
from app.clients.jejaknusantara import JejakNusantaraClient
from app.clients.lululala import LululalaClient
from app.clients.open_meteo import OpenMeteoClient
from app.clients.setarasehat import SetaraSehatClient
from app.config import Settings
from app.schemas import SourceStatus

# Data cadangan statis Kota Bandung saat STB mitra tidak merespons dan belum ada cache.
FALLBACK_FASKES: List[Dict[str, Any]] = [
    {
        "id": "fallback-rsud-bandung",
        "nama": "RSUD Kota Bandung (Data Cadangan)",
        "jenis": "rsud",
        "lat": -6.9154,
        "lon": 107.6975,
        "district": "Ujungberung",
        "area_category": "urban",
        "services": ["IGD", "Poli Umum"],
        "operating_hours": "24 Jam",
        "readiness_score": None,
        "readiness_status": "Data sementara (mitra offline)",
    },
    {
        "id": "fallback-puskesmas-coblong",
        "nama": "Puskesmas Dago / Coblong (Data Cadangan)",
        "jenis": "puskesmas",
        "lat": -6.8856,
        "lon": 107.6137,
        "district": "Coblong",
        "area_category": "urban",
        "services": ["Poli Umum", "P3K"],
        "operating_hours": "08:00 - 15:00",
        "readiness_score": None,
        "readiness_status": "Data sementara (mitra offline)",
    },
]

FALLBACK_DESTINASI: List[Dict[str, Any]] = [
    {
        "id": "fallback-gedung-sate",
        "nama": "Gedung Sate (Data Cadangan)",
        "kategori": "sejarah",
        "region": "Bandung",
        "description": "Ikon bersejarah Kota Bandung (data cadangan saat layanan JejakNusantara offline).",
        "lat": -6.9025,
        "lon": 107.6187,
        "coordinates_loaded": True,
        "visit_information": "Jl. Diponegoro No. 22, Kota Bandung.",
        "stories": [],
    },
    {
        "id": "fallback-jalan-braga",
        "nama": "Kawasan Jalan Braga (Data Cadangan)",
        "kategori": "budaya",
        "region": "Bandung",
        "description": "Kawasan wisata heritage di pusat Kota Bandung (data cadangan saat layanan JejakNusantara offline).",
        "lat": -6.9175,
        "lon": 107.6093,
        "coordinates_loaded": True,
        "visit_information": "Jl. Braga, Kecamatan Sumur Bandung, Kota Bandung.",
        "stories": [],
    },
]


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 2)


def _map_faskes(raw: Dict[str, Any]) -> Dict[str, Any]:
    """ACL mapper: HealthFacilityResponse (SetaraSehat) -> skema FaskesItem LintasSiaga."""
    return {
        "id": str(raw.get("id", "")),
        "nama": str(raw.get("name", "Fasilitas Kesehatan")),
        "jenis": str(raw.get("facility_type", "lainnya")),
        "lat": float(raw["latitude"]),
        "lon": float(raw["longitude"]),
        "district": str(raw.get("district", "")),
        "area_category": raw.get("area_category"),
        "services": list(raw.get("services") or []),
        "operating_hours": raw.get("operating_hours"),
        "readiness_score": raw.get("readiness_score"),
        "readiness_status": raw.get("readiness_status"),
        "distance_km": None,
        "route_risk": None,
    }


def _map_destinasi_summary(raw: Dict[str, Any]) -> Dict[str, Any]:
    """ACL mapper: DestinationSummary (JejakNusantara) -> skema DestinasiItem LintasSiaga."""
    return {
        "id": str(raw.get("id", "")),
        "nama": str(raw.get("name", "Destinasi Wisata")),
        "kategori": str(raw.get("category", "umum")),
        "region": str(raw.get("region", "")),
        "description": str(raw.get("description", "")),
        "lat": None,
        "lon": None,
        "coordinates_loaded": False,
        "distance_km": None,
    }


def _map_destinasi_detail(raw: Dict[str, Any]) -> Dict[str, Any]:
    """ACL mapper: DestinationDetail (JejakNusantara) -> skema DestinasiDetailItem LintasSiaga."""
    stories = [
        {
            "id": str(s.get("id", "")),
            "title": str(s.get("title", "")),
            "category": str(s.get("category", "")),
        }
        for s in (raw.get("stories") or [])
        if isinstance(s, dict)
    ]
    return {
        "id": str(raw.get("id", "")),
        "nama": str(raw.get("name", "Destinasi Wisata")),
        "kategori": str(raw.get("category", "umum")),
        "region": str(raw.get("region", "")),
        "description": str(raw.get("description", "")),
        "lat": float(raw["latitude"]) if raw.get("latitude") is not None else None,
        "lon": float(raw["longitude"]) if raw.get("longitude") is not None else None,
        "coordinates_loaded": raw.get("latitude") is not None and raw.get("longitude") is not None,
        "distance_km": None,
        "visit_information": raw.get("visit_information"),
        "stories": stories,
    }


def _combine_status(statuses: List[SourceStatus]) -> SourceStatus:
    if any(s == "fallback" for s in statuses):
        return "fallback"
    if any(s == "cached" for s in statuses):
        return "cached"
    return "live"


class IntegrationOrchestrator:
    def __init__(
        self,
        settings: Settings,
        cache: TTLCache,
        lululala: LululalaClient,
        setarasehat: SetaraSehatClient,
        jejaknusantara: JejakNusantaraClient,
        open_meteo: OpenMeteoClient,
    ) -> None:
        self.settings = settings
        self.cache = cache
        self.lululala = lululala
        self.setarasehat = setarasehat
        self.jejaknusantara = jejaknusantara
        self.open_meteo = open_meteo

    # ------------------------------------------------------------------
    # Health check gabungan
    # ------------------------------------------------------------------
    async def check_health(self) -> Dict[str, Any]:
        async def probe_lululala() -> Dict[str, Any]:
            try:
                _, status_code, latency_ms = await self.lululala.health()
                return {
                    "service": "lululala-core",
                    "url": self.lululala.base_url,
                    "status": "ok",
                    "http_status": status_code,
                    "latency_ms": latency_ms,
                    "partner_auth": "configured" if self.settings.lululala_api_key else "not_configured",
                    "detail": "Core microservice LintasSiaga aktif.",
                }
            except UpstreamError as exc:
                return {
                    "service": "lululala-core",
                    "url": self.lululala.base_url,
                    "status": "down",
                    "http_status": exc.status_code,
                    "latency_ms": None,
                    "partner_auth": "configured" if self.settings.lululala_api_key else "not_configured",
                    "detail": exc.message,
                }

        async def probe_setarasehat() -> Dict[str, Any]:
            try:
                _, status_code, latency_ms = await self.setarasehat.health()
                partner_auth = "not_configured"
                detail = "Layanan SetaraSehat aktif."
                status = "ok"
                if self.setarasehat.has_api_key:
                    try:
                        auth_res = await self.setarasehat.partner_check()
                        partner_group = auth_res.get("partner_group", "mitra")
                        partner_auth = f"authorized ({partner_group})"
                    except UpstreamError as auth_exc:
                        partner_auth = f"error_{auth_exc.status_code or 'network'}"
                        status = "degraded"
                        detail = f"Health SetaraSehat aktif, tetapi cek X-API-Key gagal: {auth_exc.message}"
                return {
                    "service": "setarasehat",
                    "url": self.setarasehat.base_url,
                    "status": status,
                    "http_status": status_code,
                    "latency_ms": latency_ms,
                    "partner_auth": partner_auth,
                    "detail": detail,
                }
            except UpstreamError as exc:
                return {
                    "service": "setarasehat",
                    "url": self.setarasehat.base_url,
                    "status": "down",
                    "http_status": exc.status_code,
                    "latency_ms": None,
                    "partner_auth": "unknown",
                    "detail": exc.message,
                }

        async def probe_jejaknusantara() -> Dict[str, Any]:
            try:
                _, status_code, latency_ms = await self.jejaknusantara.health()
                return {
                    "service": "jejaknusantara",
                    "url": self.jejaknusantara.base_url,
                    "status": "ok",
                    "http_status": status_code,
                    "latency_ms": latency_ms,
                    "partner_auth": "public",
                    "detail": "Layanan JejakNusantara aktif.",
                }
            except UpstreamError as exc:
                return {
                    "service": "jejaknusantara",
                    "url": self.jejaknusantara.base_url,
                    "status": "down",
                    "http_status": exc.status_code,
                    "latency_ms": None,
                    "partner_auth": "public",
                    "detail": exc.message,
                }

        res_l, res_s, res_j = await asyncio.gather(
            probe_lululala(), probe_setarasehat(), probe_jejaknusantara()
        )
        upstreams = {
            "lululala": res_l,
            "setarasehat": res_s,
            "jejaknusantara": res_j,
        }
        overall = "ok" if all(u["status"] == "ok" for u in upstreams.values()) else "degraded"
        return {
            "status": overall,
            "service": "lululala-integration",
            "version": "1.0.0",
            "checked_at": datetime.now(timezone.utc).isoformat(),
            "upstreams": upstreams,
        }

    # ------------------------------------------------------------------
    # Helper aman ke LintasSiaga Core (route-risk & nearby hazards)
    # ------------------------------------------------------------------
    async def _route_risk_safe(
        self, from_lat: float, from_lon: float, to_lat: float, to_lon: float
    ) -> Dict[str, Any]:
        cache_key = f"route_risk:{from_lat:.4f},{from_lon:.4f}->{to_lat:.4f},{to_lon:.4f}"
        try:
            data = await self.lululala.route_risk(from_lat, from_lon, to_lat, to_lon)
            self.cache.set(cache_key, data, ttl_seconds=60)
            causes = list(data.get("causes") or [])
            return {
                "source_status": "live",
                "risk_level": data.get("risk_level"),
                "risk_score": data.get("risk_score"),
                "weather_factor": data.get("weather_factor"),
                "matching_mode": data.get("matching_mode"),
                "causes_count": len(causes),
                "causes": causes,
                "message": f"Risiko rute dinilai langsung dari LintasSiaga ({data.get('risk_level')}).",
            }
        except UpstreamError as exc:
            stale = self.cache.get(cache_key, allow_stale=True)
            if stale is not None:
                data = stale.value
                causes = list(data.get("causes") or [])
                return {
                    "source_status": "cached",
                    "risk_level": data.get("risk_level"),
                    "risk_score": data.get("risk_score"),
                    "weather_factor": data.get("weather_factor"),
                    "matching_mode": data.get("matching_mode"),
                    "causes_count": len(causes),
                    "causes": causes,
                    "message": "LintasSiaga sedang tidak merespons; menampilkan penilaian risiko rute dari cache terakhir.",
                }
            return {
                "source_status": "fallback",
                "risk_level": None,
                "risk_score": None,
                "weather_factor": None,
                "matching_mode": None,
                "causes_count": 0,
                "causes": [],
                "message": f"Penilaian risiko rute belum tersedia ({exc.message}).",
            }

    async def _nearby_hazards_safe(self, lat: float, lon: float, delta: float = 0.015) -> Dict[str, Any]:
        bbox = f"{lon - delta:.5f},{lat - delta:.5f},{lon + delta:.5f},{lat + delta:.5f}"
        cache_key = f"hazards:{bbox}"
        try:
            data = await self.lululala.hazards(bbox=bbox)
            self.cache.set(cache_key, data, ttl_seconds=120)
            hazards = list(data.get("hazards") or [])
            return {
                "source_status": "live",
                "total": len(hazards),
                "hazards": hazards,
                "message": (
                    f"Ditemukan {len(hazards)} titik rawan di sekitar tujuan."
                    if hazards
                    else "Tidak ada titik rawan aktif di sekitar tujuan."
                ),
            }
        except UpstreamError as exc:
            stale = self.cache.get(cache_key, allow_stale=True)
            if stale is not None:
                hazards = list(stale.value.get("hazards") or [])
                return {
                    "source_status": "cached",
                    "total": len(hazards),
                    "hazards": hazards,
                    "message": "Menampilkan titik rawan sekitar tujuan dari cache terakhir.",
                }
            return {
                "source_status": "fallback",
                "total": 0,
                "hazards": [],
                "message": f"Data titik rawan sekitar belum dapat dimuat ({exc.message}).",
            }

    # ------------------------------------------------------------------
    # Integrasi Mitra 1: SetaraSehat (Faskes + Readiness + Risiko Rute)
    # ------------------------------------------------------------------
    async def _fetch_facilities_cached(
        self,
        *,
        bbox: Optional[str] = None,
        facility_type: Optional[str] = None,
        district: Optional[str] = None,
    ) -> tuple[List[Dict[str, Any]], SourceStatus, Optional[str], str]:
        cache_key = f"faskes:list:{bbox or ''}:{facility_type or ''}:{district or ''}"
        fresh = self.cache.get(cache_key, allow_stale=False)
        if fresh is not None:
            return (
                fresh.value,
                "cached",
                fresh.cached_at,
                "Menampilkan daftar faskes SetaraSehat dari cache aktif.",
            )
        try:
            raw_items = await self.setarasehat.list_facilities(
                bbox=bbox, facility_type=facility_type, district=district
            )
            mapped = [_map_faskes(item) for item in raw_items if isinstance(item, dict)]
            entry = self.cache.set(cache_key, mapped, self.settings.cache_ttl_seconds)
            return (
                mapped,
                "live",
                entry.cached_at,
                "Data fasilitas kesehatan berhasil diambil langsung dari SetaraSehat.",
            )
        except UpstreamError as exc:
            stale = self.cache.get(cache_key, allow_stale=True)
            if stale is not None:
                return (
                    stale.value,
                    "cached",
                    stale.cached_at,
                    f"Layanan SetaraSehat sedang bermasalah ({exc.message}); menampilkan data cache terakhir.",
                )
            fallback = [dict(f) for f in FALLBACK_FASKES]
            if facility_type:
                ft = facility_type.strip().lower()
                fallback = [f for f in fallback if f["jenis"].lower() == ft] or fallback
            if district:
                dist = district.strip().lower()
                fallback = [f for f in fallback if dist in f["district"].lower()] or fallback
            return (
                fallback,
                "fallback",
                None,
                f"Layanan SetaraSehat tidak dapat dihubungi ({exc.message}); menampilkan data cadangan sementara.",
            )

    async def list_faskes(
        self,
        *,
        lat: Optional[float] = None,
        lon: Optional[float] = None,
        bbox: Optional[str] = None,
        facility_type: Optional[str] = None,
        district: Optional[str] = None,
        include_risk: bool = False,
        risk_limit: int = 3,
    ) -> Dict[str, Any]:
        items, status, cached_at, message = await self._fetch_facilities_cached(
            bbox=bbox, facility_type=facility_type, district=district
        )
        result_items = [dict(item) for item in items]
        if lat is not None and lon is not None:
            for item in result_items:
                item["distance_km"] = haversine_km(lat, lon, item["lat"], item["lon"])
            result_items.sort(key=lambda x: x["distance_km"] if x["distance_km"] is not None else 99999.0)

            if include_risk and result_items:
                top_n = max(1, min(5, risk_limit))
                targets = result_items[:top_n]
                risks = await asyncio.gather(
                    *(self._route_risk_safe(lat, lon, t["lat"], t["lon"]) for t in targets)
                )
                for target, risk in zip(targets, risks):
                    target["route_risk"] = risk

        return {
            "source_status": status,
            "source": "setarasehat",
            "cached_at": cached_at,
            "message": message,
            "total": len(result_items),
            "items": result_items,
        }

    async def get_faskes_detail(
        self,
        facility_id: str,
        *,
        from_lat: Optional[float] = None,
        from_lon: Optional[float] = None,
        topic: Optional[str] = None,
    ) -> Dict[str, Any]:
        items, list_status, _, _ = await self._fetch_facilities_cached()
        matched = next((dict(f) for f in items if f["id"] == facility_id), None)

        readiness_cache_key = f"faskes:readiness:{facility_id}"
        readiness_data: Optional[Dict[str, Any]] = None
        readiness_status: SourceStatus = "live"
        readiness_message = "Kesiapan faskes real-time berhasil diambil dari SetaraSehat."

        try:
            readiness_data = await self.setarasehat.get_readiness(facility_id)
            self.cache.set(readiness_cache_key, readiness_data, self.settings.cache_ttl_seconds)
        except UpstreamError as exc:
            if exc.status_code == 404 and matched is None:
                raise HTTPException(status_code=404, detail="Fasilitas kesehatan tidak ditemukan.")
            stale_r = self.cache.get(readiness_cache_key, allow_stale=True)
            if stale_r is not None:
                readiness_data = stale_r.value
                readiness_status = "cached"
                readiness_message = (
                    f"Kesiapan real-time tidak tersedia ({exc.message}); menampilkan data kesiapan dari cache."
                )
            else:
                readiness_status = "fallback"
                if exc.status_code in (401, 403):
                    readiness_message = (
                        "Kunci X-API-Key SetaraSehat belum diisi atau ditolak; menampilkan kesiapan dasar dari daftar faskes."
                    )
                else:
                    readiness_message = (
                        f"Endpoint kesiapan SetaraSehat sedang tidak dapat dihubungi ({exc.message}); "
                        "menampilkan kesiapan dasar dari daftar faskes."
                    )

        if matched is None and readiness_data is None:
            raise HTTPException(status_code=404, detail="Fasilitas kesehatan tidak ditemukan.")

        if matched is None and readiness_data is not None:
            matched = {
                "id": str(readiness_data.get("facility_id", facility_id)),
                "nama": str(readiness_data.get("facility_name", "Fasilitas Kesehatan")),
                "jenis": "lainnya",
                "lat": 0.0,
                "lon": 0.0,
                "district": "",
                "area_category": None,
                "services": [],
                "operating_hours": None,
                "readiness_score": readiness_data.get("readiness_score"),
                "readiness_status": readiness_data.get("readiness_status"),
                "distance_km": None,
                "route_risk": None,
            }

        assert matched is not None
        if readiness_data is not None:
            matched["readiness_score"] = readiness_data.get("readiness_score", matched.get("readiness_score"))
            matched["readiness_status"] = readiness_data.get("readiness_status", matched.get("readiness_status"))
            readiness_out = {
                "source_status": readiness_status,
                "facility_id": str(readiness_data.get("facility_id", matched["id"])),
                "facility_name": str(readiness_data.get("facility_name", matched["nama"])),
                "readiness_score": readiness_data.get("readiness_score"),
                "readiness_status": readiness_data.get("readiness_status"),
                "confirmation_count_24h": int(readiness_data.get("confirmation_count_24h") or 0),
                "last_confirmed_at": readiness_data.get("last_confirmed_at"),
                "message": readiness_message,
            }
        else:
            readiness_out = {
                "source_status": readiness_status,
                "facility_id": matched["id"],
                "facility_name": matched["nama"],
                "readiness_score": matched.get("readiness_score"),
                "readiness_status": matched.get("readiness_status"),
                "confirmation_count_24h": 0,
                "last_confirmed_at": None,
                "message": readiness_message,
            }

        async def fetch_articles() -> tuple[List[Dict[str, Any]], SourceStatus]:
            art_key = f"setarasehat:articles:{topic or ''}"
            fresh_art = self.cache.get(art_key, allow_stale=False)
            if fresh_art is not None:
                return fresh_art.value[:3], "cached"
            try:
                arts = await self.setarasehat.list_articles(topic=topic)
                self.cache.set(art_key, arts, self.settings.cache_ttl_seconds)
                return arts[:3], "live"
            except UpstreamError:
                stale_art = self.cache.get(art_key, allow_stale=True)
                if stale_art is not None:
                    return stale_art.value[:3], "cached"
                return [], "fallback"

        route_risk: Optional[Dict[str, Any]] = None
        if from_lat is not None and from_lon is not None and (matched["lat"] != 0.0 or matched["lon"] != 0.0):
            matched["distance_km"] = haversine_km(from_lat, from_lon, matched["lat"], matched["lon"])
            route_risk, (articles, articles_status) = await asyncio.gather(
                self._route_risk_safe(from_lat, from_lon, matched["lat"], matched["lon"]),
                fetch_articles(),
            )
            matched["route_risk"] = route_risk
        else:
            articles, articles_status = await fetch_articles()

        statuses: List[SourceStatus] = [list_status, readiness_status]
        if route_risk is not None:
            statuses.append(route_risk["source_status"])
        overall = _combine_status(statuses)
        msg = (
            "Detail faskes, kesiapan, dan risiko rute berhasil digabungkan."
            if overall == "live"
            else "Detail faskes ditampilkan dengan sebagian data dari cache/fallback agar tetap tersedia."
        )
        return {
            "source_status": overall,
            "message": msg,
            "faskes": matched,
            "readiness": readiness_out,
            "route_risk": route_risk,
            "articles_status": articles_status,
            "articles": articles,
        }

    # ------------------------------------------------------------------
    # Integrasi Mitra 2: JejakNusantara (Anti N+1, Lazy Detail + Risiko)
    # ------------------------------------------------------------------
    async def list_destinasi(
        self,
        *,
        q: Optional[str] = None,
        region: Optional[str] = None,
        category: Optional[str] = None,
        lat: Optional[float] = None,
        lon: Optional[float] = None,
    ) -> Dict[str, Any]:
        cache_key = f"destinasi:list:{q or ''}:{region or ''}:{category or ''}"
        fresh = self.cache.get(cache_key, allow_stale=False)
        if fresh is not None:
            items = [dict(i) for i in fresh.value]
            status: SourceStatus = "cached"
            cached_at: Optional[str] = fresh.cached_at
            message = "Menampilkan daftar destinasi JejakNusantara dari cache aktif."
        else:
            try:
                raw_items = await self.jejaknusantara.list_destinations(
                    q=q, region=region, category=category
                )
                items = [_map_destinasi_summary(item) for item in raw_items if isinstance(item, dict)]
                entry = self.cache.set(cache_key, items, self.settings.cache_ttl_seconds)
                status = "live"
                cached_at = entry.cached_at
                message = (
                    "Daftar destinasi diambil langsung dari JejakNusantara "
                    "(koordinat dimuat secara lazy pada endpoint detail untuk menghindari N+1 request)."
                )
            except UpstreamError as exc:
                stale = self.cache.get(cache_key, allow_stale=True)
                if stale is not None:
                    items = [dict(i) for i in stale.value]
                    status = "cached"
                    cached_at = stale.cached_at
                    message = (
                        f"Layanan JejakNusantara sedang bermasalah ({exc.message}); "
                        "menampilkan daftar destinasi dari cache terakhir."
                    )
                else:
                    items = [
                        {
                            "id": d["id"],
                            "nama": d["nama"],
                            "kategori": d["kategori"],
                            "region": d["region"],
                            "description": d["description"],
                            "lat": d["lat"],
                            "lon": d["lon"],
                            "coordinates_loaded": d["coordinates_loaded"],
                            "distance_km": None,
                        }
                        for d in FALLBACK_DESTINASI
                    ]
                    if q:
                        ql = q.strip().lower()
                        items = [i for i in items if ql in i["nama"].lower() or ql in i["description"].lower()] or items
                    if region:
                        rl = region.strip().lower()
                        items = [i for i in items if rl in i["region"].lower()] or items
                    if category:
                        cl = category.strip().lower()
                        items = [i for i in items if cl in i["kategori"].lower()] or items
                    status = "fallback"
                    cached_at = None
                    message = (
                        f"Layanan JejakNusantara tidak dapat dihubungi ({exc.message}); "
                        "menampilkan destinasi cadangan sementara."
                    )

        # Lengkapi koordinat dari detail cache jika sebelumnya pernah dibuka (tanpa panggilan HTTP baru).
        for item in items:
            if not item.get("coordinates_loaded"):
                det = self.cache.get(f"destinasi:detail:{item['id']}", allow_stale=True)
                if det is not None and det.value.get("lat") is not None and det.value.get("lon") is not None:
                    item["lat"] = det.value["lat"]
                    item["lon"] = det.value["lon"]
                    item["coordinates_loaded"] = True
            if lat is not None and lon is not None and item["lat"] is not None and item["lon"] is not None:
                item["distance_km"] = haversine_km(lat, lon, item["lat"], item["lon"])

        if lat is not None and lon is not None:
            items.sort(key=lambda x: x["distance_km"] if x["distance_km"] is not None else 99999.0)

        return {
            "source_status": status,
            "source": "jejaknusantara",
            "cached_at": cached_at,
            "message": message,
            "total": len(items),
            "items": items,
        }

    async def get_destinasi_detail(
        self,
        destination_id: str,
        *,
        from_lat: Optional[float] = None,
        from_lon: Optional[float] = None,
        include_story: bool = False,
    ) -> Dict[str, Any]:
        cache_key = f"destinasi:detail:{destination_id}"
        destinasi: Optional[Dict[str, Any]] = None
        dest_status: SourceStatus = "live"
        cached_at: Optional[str] = None
        message = "Detail destinasi, koordinat, dan konteks risiko jalan berhasil dimuat."

        fresh = self.cache.get(cache_key, allow_stale=False)
        if fresh is not None:
            destinasi = dict(fresh.value)
            dest_status = "cached"
            cached_at = fresh.cached_at
            message = "Detail destinasi diambil dari cache (hemat beban STB JejakNusantara)."
        else:
            try:
                raw = await self.jejaknusantara.get_destination(destination_id)
                destinasi = _map_destinasi_detail(raw)
                entry = self.cache.set(cache_key, destinasi, self.settings.detail_cache_ttl_seconds)
                dest_status = "live"
                cached_at = entry.cached_at
            except UpstreamError as exc:
                if exc.status_code == 404:
                    raise HTTPException(status_code=404, detail="Destinasi wisata tidak ditemukan.")
                stale = self.cache.get(cache_key, allow_stale=True)
                if stale is not None:
                    destinasi = dict(stale.value)
                    dest_status = "cached"
                    cached_at = stale.cached_at
                    message = (
                        f"Layanan JejakNusantara sedang bermasalah ({exc.message}); "
                        "menampilkan detail destinasi dari cache terakhir."
                    )
                else:
                    fb = next((dict(d) for d in FALLBACK_DESTINASI if d["id"] == destination_id), None)
                    dest_status = "fallback"
                    if fb is not None:
                        destinasi = fb
                        message = (
                            f"Layanan JejakNusantara tidak dapat dihubungi ({exc.message}); "
                            "menampilkan data cadangan destinasi."
                        )
                    else:
                        return {
                            "source_status": "fallback",
                            "cached_at": None,
                            "message": (
                                f"Detail destinasi belum dapat dimuat karena JejakNusantara bermasalah ({exc.message})."
                            ),
                            "destinasi": None,
                            "route_risk": None,
                            "nearby_hazards": None,
                            "featured_story": None,
                        }

        assert destinasi is not None
        route_risk: Optional[Dict[str, Any]] = None
        nearby_hazards: Optional[Dict[str, Any]] = None
        featured_story: Optional[Dict[str, Any]] = None

        tasks: Dict[str, Any] = {}
        if destinasi.get("lat") is not None and destinasi.get("lon") is not None:
            tasks["hazards"] = self._nearby_hazards_safe(destinasi["lat"], destinasi["lon"])
            if from_lat is not None and from_lon is not None:
                destinasi["distance_km"] = haversine_km(from_lat, from_lon, destinasi["lat"], destinasi["lon"])
                tasks["risk"] = self._route_risk_safe(from_lat, from_lon, destinasi["lat"], destinasi["lon"])

        if include_story and destinasi.get("stories"):
            first_story_id = destinasi["stories"][0]["id"]
            tasks["story"] = self.get_story(first_story_id)

        if tasks:
            keys = list(tasks.keys())
            results = await asyncio.gather(*(tasks[k] for k in keys))
            resolved = dict(zip(keys, results))
            route_risk = resolved.get("risk")
            nearby_hazards = resolved.get("hazards")
            if "story" in resolved and resolved["story"].get("story"):
                featured_story = resolved["story"]["story"]

        statuses: List[SourceStatus] = [dest_status]
        if route_risk is not None:
            statuses.append(route_risk["source_status"])
        if nearby_hazards is not None:
            statuses.append(nearby_hazards["source_status"])

        return {
            "source_status": _combine_status(statuses),
            "cached_at": cached_at,
            "message": message,
            "destinasi": destinasi,
            "route_risk": route_risk,
            "nearby_hazards": nearby_hazards,
            "featured_story": featured_story,
        }

    async def get_story(self, story_id: str) -> Dict[str, Any]:
        cache_key = f"destinasi:story:{story_id}"
        fresh = self.cache.get(cache_key, allow_stale=False)
        if fresh is not None:
            return {
                "source_status": "cached",
                "cached_at": fresh.cached_at,
                "message": "Cerita budaya dimuat dari cache aktif.",
                "story": fresh.value,
            }
        try:
            story = await self.jejaknusantara.get_cultural_story(story_id)
            entry = self.cache.set(cache_key, story, self.settings.detail_cache_ttl_seconds)
            return {
                "source_status": "live",
                "cached_at": entry.cached_at,
                "message": "Cerita budaya berhasil diambil dari JejakNusantara.",
                "story": story,
            }
        except UpstreamError as exc:
            if exc.status_code == 404:
                raise HTTPException(status_code=404, detail="Cerita budaya tidak ditemukan.")
            stale = self.cache.get(cache_key, allow_stale=True)
            if stale is not None:
                return {
                    "source_status": "cached",
                    "cached_at": stale.cached_at,
                    "message": f"JejakNusantara bermasalah ({exc.message}); menampilkan cerita dari cache.",
                    "story": stale.value,
                }
            return {
                "source_status": "fallback",
                "cached_at": None,
                "message": f"Cerita budaya sedang tidak dapat dimuat ({exc.message}).",
                "story": None,
            }

    # ------------------------------------------------------------------
    # Ringkasan gabungan 3 domain (LintasSiaga + SetaraSehat + JejakNusantara)
    # ------------------------------------------------------------------
    async def get_ringkasan_kota(self) -> Dict[str, Any]:
        async def fetch_lululala_summary() -> Dict[str, Any]:
            key = "lululala:summary"
            try:
                data = await self.lululala.summary()
                entry = self.cache.set(key, data, ttl_seconds=60)
                return {
                    "source_status": "live",
                    "cached_at": entry.cached_at,
                    "message": "Ringkasan kondisi jalan diambil langsung dari LintasSiaga.",
                    "data": data,
                }
            except UpstreamError as exc:
                stale = self.cache.get(key, allow_stale=True)
                if stale is not None:
                    return {
                        "source_status": "cached",
                        "cached_at": stale.cached_at,
                        "message": f"Core LintasSiaga bermasalah ({exc.message}); memakai ringkasan cache.",
                        "data": stale.value,
                    }
                return {
                    "source_status": "fallback",
                    "cached_at": None,
                    "message": f"Ringkasan jalan LintasSiaga sedang tidak tersedia ({exc.message}).",
                    "data": {
                        "city": "Bandung",
                        "active_hazards": 0,
                        "easing_hazards": 0,
                        "active_reports": 0,
                        "weather": {"rain_mm": 0.0, "weather_factor": 0.0, "recorded_at": None},
                    },
                }

        async def fetch_health_summary() -> Dict[str, Any]:
            res = await self.list_faskes()
            items = res["items"]
            scores = [i["readiness_score"] for i in items if i.get("readiness_score") is not None]
            siap = sum(1 for i in items if "siap" in str(i.get("readiness_status") or "").lower())
            return {
                "source_status": res["source_status"],
                "cached_at": res["cached_at"],
                "message": res["message"],
                "data": {
                    "total_faskes": res["total"],
                    "faskes_siap": siap,
                    "rata_rata_readiness": round(sum(scores) / len(scores), 1) if scores else None,
                },
            }

        async def fetch_tourism_summary() -> Dict[str, Any]:
            res = await self.list_destinasi()
            items = res["items"]
            regions = sorted({i["region"] for i in items if i.get("region")})
            return {
                "source_status": res["source_status"],
                "cached_at": res["cached_at"],
                "message": res["message"],
                "data": {
                    "total_destinasi": res["total"],
                    "wilayah_tersedia": regions,
                },
            }

        s_lulu, s_health, s_tour = await asyncio.gather(
            fetch_lululala_summary(), fetch_health_summary(), fetch_tourism_summary()
        )
        overall = _combine_status(
            [s_lulu["source_status"], s_health["source_status"], s_tour["source_status"]]
        )
        msg = (
            "Seluruh layanan (LintasSiaga, SetaraSehat, JejakNusantara) aktif dan tersinkron."
            if overall == "live"
            else "Ringkasan gabungan tersedia; sebagian data berasal dari cache atau fallback."
        )
        return {
            "city": "Bandung",
            "source_status": overall,
            "updated_at": datetime.now(timezone.utc).isoformat(),
            "message": msg,
            "lululala": s_lulu,
            "setarasehat": s_health,
            "jejaknusantara": s_tour,
        }

    # ------------------------------------------------------------------
    # API Publik Open-Meteo -> Core LintasSiaga /internal/weather
    # ------------------------------------------------------------------
    async def sync_weather(self) -> Dict[str, Any]:
        try:
            rain_mm = await self.open_meteo.current_rain_mm(
                self.settings.bandung_lat, self.settings.bandung_lon
            )
        except UpstreamError as exc:
            return {
                "synced": False,
                "source_status": "fallback",
                "city": "Bandung",
                "rain_mm": None,
                "weather_factor": None,
                "recorded_at": None,
                "message": f"Gagal mengambil curah hujan dari Open-Meteo ({exc.message}).",
            }

        try:
            ingested = await self.lululala.ingest_weather(rain_mm)
            return {
                "synced": True,
                "source_status": "live",
                "city": "Bandung",
                "rain_mm": ingested.get("rain_mm", rain_mm),
                "weather_factor": ingested.get("weather_factor"),
                "recorded_at": ingested.get("recorded_at"),
                "message": f"Curah hujan Bandung ({rain_mm} mm) dari Open-Meteo berhasil disinkronkan ke Core LintasSiaga.",
            }
        except UpstreamError as exc:
            return {
                "synced": False,
                "source_status": "fallback",
                "city": "Bandung",
                "rain_mm": rain_mm,
                "weather_factor": round(min(1.2, rain_mm / 10.0), 2),
                "recorded_at": None,
                "message": (
                    f"Curah hujan Open-Meteo terbaca ({rain_mm} mm), tetapi gagal dikirim ke Core LintasSiaga "
                    f"({exc.message})."
                ),
            }
