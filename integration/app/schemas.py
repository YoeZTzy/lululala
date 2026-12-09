"""Skema respons Pydantic untuk layanan integrasi LintasSiaga."""
from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field

SourceStatus = Literal["live", "cached", "fallback"]


class UpstreamHealth(BaseModel):
    service: str
    url: str
    status: Literal["ok", "degraded", "down"]
    http_status: Optional[int] = None
    latency_ms: Optional[int] = None
    partner_auth: Optional[str] = None
    detail: str


class IntegrationHealthOut(BaseModel):
    status: Literal["ok", "degraded"]
    service: str = "lululala-integration"
    version: str = "1.0.0"
    checked_at: str
    upstreams: Dict[str, UpstreamHealth]


class RouteRiskSummary(BaseModel):
    source_status: SourceStatus
    risk_level: Optional[Literal["Aman", "Waspada", "Hindari"]] = None
    risk_score: Optional[float] = None
    weather_factor: Optional[float] = None
    matching_mode: Optional[str] = None
    causes_count: int = 0
    causes: List[Dict[str, Any]] = Field(default_factory=list)
    message: str


class FaskesItem(BaseModel):
    id: str
    nama: str
    jenis: str
    lat: float
    lon: float
    district: str
    area_category: Optional[str] = None
    services: List[str] = Field(default_factory=list)
    operating_hours: Optional[str] = None
    readiness_score: Optional[float] = None
    readiness_status: Optional[str] = None
    distance_km: Optional[float] = None
    route_risk: Optional[RouteRiskSummary] = None


class FaskesListOut(BaseModel):
    source_status: SourceStatus
    source: str = "setarasehat"
    cached_at: Optional[str] = None
    message: str
    total: int
    items: List[FaskesItem]


class ArticleItem(BaseModel):
    id: str
    title: str
    topic: str
    summary: str
    reference_source: str
    credibility_score: float
    updated_at: str


class FaskesReadinessDetail(BaseModel):
    source_status: SourceStatus
    facility_id: str
    facility_name: str
    readiness_score: Optional[float] = None
    readiness_status: Optional[str] = None
    confirmation_count_24h: int = 0
    last_confirmed_at: Optional[str] = None
    message: str


class FaskesDetailOut(BaseModel):
    source_status: SourceStatus
    message: str
    faskes: FaskesItem
    readiness: FaskesReadinessDetail
    route_risk: Optional[RouteRiskSummary] = None
    articles_status: SourceStatus
    articles: List[ArticleItem] = Field(default_factory=list)


class DestinasiItem(BaseModel):
    id: str
    nama: str
    kategori: str
    region: str
    description: str
    lat: Optional[float] = None
    lon: Optional[float] = None
    coordinates_loaded: bool = False
    distance_km: Optional[float] = None


class DestinasiListOut(BaseModel):
    source_status: SourceStatus
    source: str = "jejaknusantara"
    cached_at: Optional[str] = None
    message: str
    total: int
    items: List[DestinasiItem]


class StorySummaryItem(BaseModel):
    id: str
    title: str
    category: str


class StoryDetailOut(BaseModel):
    source_status: SourceStatus
    cached_at: Optional[str] = None
    message: str
    story: Optional[Dict[str, Any]] = None


class DestinasiDetailItem(DestinasiItem):
    visit_information: Optional[str] = None
    stories: List[StorySummaryItem] = Field(default_factory=list)


class NearbyHazardsSummary(BaseModel):
    source_status: SourceStatus
    total: int = 0
    hazards: List[Dict[str, Any]] = Field(default_factory=list)
    message: str


class DestinasiDetailOut(BaseModel):
    source_status: SourceStatus
    cached_at: Optional[str] = None
    message: str
    destinasi: Optional[DestinasiDetailItem] = None
    route_risk: Optional[RouteRiskSummary] = None
    nearby_hazards: Optional[NearbyHazardsSummary] = None
    featured_story: Optional[Dict[str, Any]] = None


class RingkasanSection(BaseModel):
    source_status: SourceStatus
    cached_at: Optional[str] = None
    message: str
    data: Dict[str, Any]


class RingkasanKotaOut(BaseModel):
    city: str = "Bandung"
    source_status: SourceStatus
    updated_at: str
    message: str
    lululala: RingkasanSection
    setarasehat: RingkasanSection
    jejaknusantara: RingkasanSection


class WeatherSyncOut(BaseModel):
    synced: bool
    source_status: SourceStatus
    city: str = "Bandung"
    rain_mm: Optional[float] = None
    weather_factor: Optional[float] = None
    recorded_at: Optional[str] = None
    message: str
