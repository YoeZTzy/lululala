"""Definisi endpoint /integration untuk LintasSiaga + SetaraSehat + JejakNusantara + Open-Meteo."""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Path, Query, Request

from app.schemas import (
    DestinasiDetailOut,
    DestinasiListOut,
    FaskesDetailOut,
    FaskesListOut,
    IntegrationHealthOut,
    RingkasanKotaOut,
    StoryDetailOut,
    WeatherSyncOut,
)
from app.services.orchestrator import IntegrationOrchestrator

router = APIRouter(prefix="/integration", tags=["Layanan Integrasi"])


def get_orchestrator(request: Request) -> IntegrationOrchestrator:
    return request.app.state.orchestrator


@router.get(
    "/health",
    response_model=IntegrationHealthOut,
    summary="Cek status layanan integrasi dan konektivitas 3 upstream",
)
async def integration_health(orch: IntegrationOrchestrator = Depends(get_orchestrator)):
    """Memeriksa status layanan integrasi serta ketersediaan Core LintasSiaga, SetaraSehat, dan JejakNusantara."""
    return await orch.check_health()


@router.get(
    "/faskes",
    response_model=FaskesListOut,
    summary="Daftar fasilitas kesehatan SetaraSehat + jarak & opsi risiko rute LintasSiaga",
)
async def list_faskes(
    lat: Optional[float] = Query(None, ge=-90, le=90, description="Lintang pengguna untuk hitung jarak & urut terdekat."),
    lon: Optional[float] = Query(None, ge=-180, le=180, description="Bujur pengguna untuk hitung jarak & urut terdekat."),
    bbox: Optional[str] = Query(None, description="Filter kotak peta SetaraSehat: min_lon,min_lat,max_lon,max_lat."),
    type: Optional[str] = Query(None, description="Jenis faskes: puskesmas, klinik, rsud, apotek."),
    district: Optional[str] = Query(None, description="Filter nama kecamatan (mis. Pangalengan)."),
    include_risk: bool = Query(
        False,
        description="Jika true dan lat/lon diisi, evaluasi risiko rute LintasSiaga untuk faskes terdekat.",
    ),
    risk_limit: int = Query(3, ge=1, le=5, description="Jumlah faskes terdekat yang dinilai risiko rutenya (1–5)."),
    orch: IntegrationOrchestrator = Depends(get_orchestrator),
):
    """
    Selaras langsung dengan `getFaskes({ lat, lon })` di aplikasi mobile LintasSiaga.
    Jika SetaraSehat offline/timeout, tetap mengembalikan data cache atau cadangan (tidak 500).
    """
    return await orch.list_faskes(
        lat=lat,
        lon=lon,
        bbox=bbox,
        facility_type=type,
        district=district,
        include_risk=include_risk,
        risk_limit=risk_limit,
    )


@router.get(
    "/faskes/{facility_id}",
    response_model=FaskesDetailOut,
    summary="Detail faskes + kesiapan real-time SetaraSehat + risiko rute LintasSiaga + artikel kesehatan",
)
async def get_faskes_detail(
    facility_id: str = Path(..., description="ID fasilitas dari GET /integration/faskes."),
    from_lat: Optional[float] = Query(None, ge=-90, le=90, description="Lintang asal pengguna untuk nilai risiko rute."),
    from_lon: Optional[float] = Query(None, ge=-180, le=180, description="Bujur asal pengguna untuk nilai risiko rute."),
    topic: Optional[str] = Query(None, description="Topik artikel medis SetaraSehat (opsional, mis. demam)."),
    orch: IntegrationOrchestrator = Depends(get_orchestrator),
):
    """
    Menggabungkan kesiapan real-time `GET /facilities/{facility_id}/readiness` (dengan `X-API-Key` SetaraSehat),
    risiko rute menuju faskes dari LintasSiaga, dan artikel kesehatan terkait.
    """
    return await orch.get_faskes_detail(
        facility_id=facility_id,
        from_lat=from_lat,
        from_lon=from_lon,
        topic=topic,
    )


@router.get(
    "/destinasi",
    response_model=DestinasiListOut,
    summary="Daftar destinasi wisata JejakNusantara (anti N+1, koordinat lazy-cached)",
)
async def list_destinasi(
    q: Optional[str] = Query(None, max_length=100, description="Kata kunci nama destinasi atau judul cerita."),
    region: Optional[str] = Query(None, max_length=100, description="Filter wilayah (mis. Bandung)."),
    category: Optional[str] = Query(None, max_length=100, description="Filter kategori destinasi."),
    lat: Optional[float] = Query(None, ge=-90, le=90, description="Lintang pengguna (menghitung jarak jika koordinat sudah di-cache)."),
    lon: Optional[float] = Query(None, ge=-180, le=180, description="Bujur pengguna (menghitung jarak jika koordinat sudah di-cache)."),
    orch: IntegrationOrchestrator = Depends(get_orchestrator),
):
    """
    Selaras langsung dengan `getDestinasi({ lat, lon })` di aplikasi mobile LintasSiaga.
    Tidak melakukan N+1 request ke STB JejakNusantara: koordinat diambil lazy saat endpoint detail dipanggil.
    """
    return await orch.list_destinasi(q=q, region=region, category=category, lat=lat, lon=lon)


@router.get(
    "/destinasi/{destination_id}",
    response_model=DestinasiDetailOut,
    summary="Detail destinasi JejakNusantara (lazy koordinat + cache 30 mnt) + risiko rute & hazard sekitar",
)
async def get_destinasi_detail(
    destination_id: str = Path(..., description="ID destinasi dari GET /integration/destinasi."),
    from_lat: Optional[float] = Query(None, ge=-90, le=90, description="Lintang asal pengguna untuk nilai risiko rute."),
    from_lon: Optional[float] = Query(None, ge=-180, le=180, description="Bujur asal pengguna untuk nilai risiko rute."),
    include_story: bool = Query(False, description="Jika true, muat 1 cerita budaya pertama terkait destinasi."),
    orch: IntegrationOrchestrator = Depends(get_orchestrator),
):
    """
    Memuat detail & koordinat destinasi dari JejakNusantara secara lazy (di-cache 30 menit),
    lalu menggabungkannya dengan penilaian risiko perjalanan dan titik rawan sekitar dari LintasSiaga.
    """
    return await orch.get_destinasi_detail(
        destination_id=destination_id,
        from_lat=from_lat,
        from_lon=from_lon,
        include_story=include_story,
    )


@router.get(
    "/cerita/{story_id}",
    response_model=StoryDetailOut,
    summary="Detail cerita budaya JejakNusantara (di-cache)",
)
async def get_story(
    story_id: str = Path(..., description="ID cerita budaya dari detail destinasi."),
    orch: IntegrationOrchestrator = Depends(get_orchestrator),
):
    """Mengambil narasi cerita budaya dari JejakNusantara dengan cache dan fallback aman."""
    return await orch.get_story(story_id)


@router.get(
    "/ringkasan-kota",
    response_model=RingkasanKotaOut,
    summary="Ringkasan gabungan lintas 3 domain (Mobilitas LintasSiaga + Faskes SetaraSehat + Wisata JejakNusantara)",
)
async def get_ringkasan_kota(orch: IntegrationOrchestrator = Depends(get_orchestrator)):
    """Menggabungkan status jalan/cuaca Bandung, ringkasan kesiapan faskes, dan katalog wisata dalam 1 respons."""
    return await orch.get_ringkasan_kota()


@router.post(
    "/sync/weather",
    response_model=WeatherSyncOut,
    summary="Sinkronisasi curah hujan terkini Bandung (Open-Meteo -> Core LintasSiaga)",
)
async def sync_weather(orch: IntegrationOrchestrator = Depends(get_orchestrator)):
    """
    Mengambil curah hujan terkini Kota Bandung dari API publik Open-Meteo secara on-demand
    lalu meneruskannya ke `POST /api/internal/weather` di Core LintasSiaga memakai `X-Internal-Key`.
    """
    return await orch.sync_weather()
