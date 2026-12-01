import sqlite3
import json
import math
import re
from datetime import datetime, timedelta, timezone
from typing import List, Literal, Optional, Union
from fastapi import APIRouter, HTTPException, Depends, Path, Query
from pydantic import BaseModel, Field, field_validator
from app.api_docs import (
    GALAT_JWT,
    GALAT_KEY_MITRA,
    TAG_MITRA,
    AlertListOut,
    CommuteListOut,
    CommuteOut,
    CommuteRiskOut,
    DeletedOut,
    RiskOut,
    galat,
    sukses,
)
from app.config import DATA_DIR
from app.shared.event_bus import event_bus
from app.modules.iam.router import get_current_user, require_api_key
from app.modules.monitoring.router import get_db as get_monitoring_db, refresh_active_hazards

router = APIRouter(prefix="/api", tags=["Risiko Perjalanan"])
DB_PATH = DATA_DIR / "risk.db"

_handlers_registered = False


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def point_to_segment_distance_m(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    # Aproksimasi planar lokal Bandung (1 deg lat ~111320m, lon ~110574m)
    kx, ky = 111320.0, 110574.0
    pxm, pym = px * kx, py * ky
    axm, aym = ax * kx, ay * ky
    bxm, bym = bx * kx, by * ky
    dx, dy = bxm - axm, bym - aym
    if dx == 0 and dy == 0:
        return math.hypot(pxm - axm, pym - aym)
    t = max(0.0, min(1.0, ((pxm - axm) * dx + (pym - aym) * dy) / (dx * dx + dy * dy)))
    return math.hypot(pxm - (axm + t * dx), pym - (aym + t * dy))


def evaluate_route_risk(
    o_lat: float,
    o_lon: float,
    d_lat: float,
    d_lon: float,
    segments: Optional[list] = None,
) -> dict:
    with get_monitoring_db() as mconn:
        hazards = [h for h in refresh_active_hazards(mconn) if h["status"] == "Aktif"]
        w = mconn.execute("SELECT weather_factor FROM weather_factors ORDER BY id DESC LIMIT 1").fetchone()
        weather_factor = w["weather_factor"] if w else 0.0

    matched_hazards = []
    mode = "segments" if segments and len(segments) >= 2 else "corridor_fallback"

    for h in hazards:
        near = False
        if mode == "segments":
            for i in range(len(segments) - 1):
                dist = point_to_segment_distance_m(
                    h["lat"],
                    h["lon"],
                    segments[i]["lat"],
                    segments[i]["lon"],
                    segments[i + 1]["lat"],
                    segments[i + 1]["lon"],
                )
                if dist <= 300:
                    near = True
                    break
        else:
            if point_to_segment_distance_m(h["lat"], h["lon"], o_lat, o_lon, d_lat, d_lon) <= 500:
                near = True
        if near:
            matched_hazards.append(dict(h))

    # Rumus risiko sesuai dokumen: sum(bobot_keparahan * confidence_score) + weather_factor
    hazard_score = sum(h["severity"] * 0.5 * h["confidence_score"] for h in matched_hazards)
    total_score = round(hazard_score + weather_factor, 2)

    if total_score >= 2.5:
        level = "Hindari"
    elif total_score >= 1.0 or weather_factor >= 0.8:
        level = "Waspada"
    else:
        level = "Aman"

    return {
        "risk_level": level,
        "risk_score": total_score,
        "weather_factor": weather_factor,
        "matching_mode": mode,
        "causes": matched_hazards,
    }


def _record_alert_if_needed(conn, user_id: int, commute_id: int, route_name: str, result: dict) -> None:
    if result["risk_level"] not in ("Waspada", "Hindari"):
        return
    msg = (
        f"Rute '{route_name}' berstatus {result['risk_level']} "
        f"(skor {result['risk_score']}, {len(result['causes'])} titik rawan aktif)."
    )
    one_min_ago = (datetime.now(timezone.utc) - timedelta(seconds=60)).isoformat()
    recent = conn.execute(
        """
        SELECT id FROM alerts
        WHERE user_id = ? AND commute_id = ? AND risk_level = ? AND message = ? AND created_at >= ?
        """,
        (user_id, commute_id, result["risk_level"], msg, one_min_ago),
    ).fetchone()
    if not recent:
        conn.execute(
            "INSERT INTO alerts (user_id, commute_id, risk_level, message, created_at) VALUES (?, ?, ?, ?, ?)",
            (user_id, commute_id, result["risk_level"], msg, datetime.now(timezone.utc).isoformat()),
        )


def _handle_hazard_event(payload: dict) -> None:
    """
    Subscriber domain event dari Bounded Context Pemantauan Kondisi Jalan
    (Customer-Supplier pattern): mengevaluasi ulang rute rutin terdampak
    ketika TitikRawanAktif / TitikRawanMereda / TitikRawanSelesai diterbitkan.
    """
    hazard_id = payload.get("hazard_id")
    status = payload.get("status")
    if status != "Aktif":
        return
    with get_db() as conn:
        routes = conn.execute("SELECT * FROM commute_routes").fetchall()
        for route in routes:
            segments = json.loads(route["segments_json"]) if route["segments_json"] else None
            result = evaluate_route_risk(
                route["origin_lat"],
                route["origin_lon"],
                route["dest_lat"],
                route["dest_lon"],
                segments,
            )
            cause_ids = {c["id"] for c in result["causes"]}
            if hazard_id in cause_ids and result["risk_level"] in ("Waspada", "Hindari"):
                _record_alert_if_needed(conn, route["user_id"], route["id"], route["name"], result)


def register_risk_event_handlers() -> None:
    global _handlers_registered
    if _handlers_registered:
        return
    event_bus.subscribe("TitikRawanAktif", _handle_hazard_event)
    event_bus.subscribe("TitikRawanMereda", _handle_hazard_event)
    event_bus.subscribe("TitikRawanSelesai", _handle_hazard_event)
    _handlers_registered = True


def init_risk_db():
    register_risk_event_handlers()
    with get_db() as conn:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS commute_routes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                origin_lat REAL NOT NULL,
                origin_lon REAL NOT NULL,
                dest_lat REAL NOT NULL,
                dest_lon REAL NOT NULL,
                days TEXT NOT NULL,
                departure_time TEXT NOT NULL,
                segments_json TEXT
            );
            CREATE TABLE IF NOT EXISTS alerts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                commute_id INTEGER NOT NULL,
                risk_level TEXT NOT NULL,
                message TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
        """)
        # Migrasi tanpa merusak data lama: label asal/tujuan opsional untuk tampilan aplikasi.
        route_cols = {r[1] for r in conn.execute("PRAGMA table_info(commute_routes)")}
        for col in ("origin_label", "dest_label"):
            if col not in route_cols:
                conn.execute(f"ALTER TABLE commute_routes ADD COLUMN {col} TEXT")

        # Seed rute rutin contoh untuk akun demo@lululala.id (user_id=1) jika kosong
        r_count = conn.execute("SELECT COUNT(*) FROM commute_routes").fetchone()[0]
        if r_count == 0:
            seed_routes = [
                (
                    1,
                    "Antapani -> ITB Ganesha",
                    -6.9158,
                    107.6611,
                    -6.8915,
                    107.6107,
                    "Senin-Jumat",
                    "06:45",
                    None,
                ),
                (
                    1,
                    "Dago -> Gedung Sate",
                    -6.8780,
                    107.6185,
                    -6.9025,
                    107.6187,
                    "Senin-Jumat",
                    "08:00",
                    None,
                ),
            ]
            for route_data in seed_routes:
                cur = conn.execute(
                    """
                    INSERT INTO commute_routes
                    (user_id, name, origin_lat, origin_lon, dest_lat, dest_lon, days, departure_time, segments_json)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    route_data,
                )
                rid = cur.lastrowid
                result = evaluate_route_risk(
                    route_data[2], route_data[3], route_data[4], route_data[5], None
                )
                _record_alert_if_needed(conn, route_data[0], rid, route_data[1], result)


DAY_CODES = ["sen", "sel", "rab", "kam", "jum", "sab", "min"]
DAY_NAMES = {
    "senin": "sen", "selasa": "sel", "rabu": "rab", "kamis": "kam",
    "jumat": "jum", "jum'at": "jum", "sabtu": "sab", "minggu": "min",
}


def _day_code(token: str) -> Optional[str]:
    t = token.strip().lower()
    return t if t in DAY_CODES else DAY_NAMES.get(t)


def parse_days(text: str) -> List[str]:
    """Teks hari (format baru 'sen,sel' atau lama 'Senin-Jumat', 'Sabtu') -> daftar kode berurutan."""
    t = (text or "").strip().lower()
    if t in ("setiap hari", "tiap hari", "harian"):
        return DAY_CODES[:]
    found = set()
    for part in re.split(r"[,/]", t):
        if not part.strip():
            continue
        ends = re.split(r"\s*[-–]\s*", part.strip(), maxsplit=1)
        if len(ends) == 2:
            a, b = _day_code(ends[0]), _day_code(ends[1])
            if a and b:
                i, j = DAY_CODES.index(a), DAY_CODES.index(b)
                span = range(i, j + 1) if i <= j else list(range(i, 7)) + list(range(0, j + 1))
                found.update(DAY_CODES[k] for k in span)
        else:
            code = _day_code(ends[0])
            if code:
                found.add(code)
    return [c for c in DAY_CODES if c in found]


def _commute_out(row, with_risk: bool = False) -> dict:
    d = dict(row)
    d["days_list"] = parse_days(d["days"])
    if with_risk:
        segments = json.loads(d["segments_json"]) if d["segments_json"] else None
        d["risk"] = evaluate_route_risk(d["origin_lat"], d["origin_lon"], d["dest_lat"], d["dest_lon"], segments)
    return d


class SegmentPoint(BaseModel):
    lat: float = Field(ge=-90, le=90, examples=[-6.9158])
    lon: float = Field(ge=-180, le=180, examples=[107.6611])


SEGMENTS_DOC = (
    "Jalur rute sebagai daftar titik berurutan dari asal ke tujuan (mis. hasil OSRM/Google Directions). "
    "Dengan ≥ 2 titik, risiko dihitung dari titik rawan dalam 300 m dari jalur ini; tanpa itu, dari garis lurus asal–tujuan."
)
SEGMENTS_CONTOH = [[
    {"lat": -6.9158, "lon": 107.6611},
    {"lat": -6.9110, "lon": 107.6480},
    {"lat": -6.9000, "lon": 107.6250},
    {"lat": -6.8915, "lon": 107.6107},
]]


class CommuteReq(BaseModel):
    name: str = Field(min_length=2, max_length=120, description="Nama rute, 2–120 karakter.", examples=["Antapani -> ITB Ganesha"])
    origin_lat: float = Field(ge=-90, le=90, examples=[-6.9158])
    origin_lon: float = Field(ge=-180, le=180, examples=[107.6611])
    dest_lat: float = Field(ge=-90, le=90, examples=[-6.8915])
    dest_lon: float = Field(ge=-180, le=180, examples=[107.6107])
    # Format baru: daftar kode hari ["sen","sel",...]; format lama: teks bebas (mis. "Senin-Jumat").
    days: Union[List[Literal["sen", "sel", "rab", "kam", "jum", "sab", "min"]], str] = Field(
        default="Senin-Jumat",
        description=(
            "Hari berangkat. **Disarankan** daftar kode hari `sen, sel, rab, kam, jum, sab, min` (urutan bebas, "
            "disimpan urut Senin–Minggu). Teks lama seperti `Senin-Jumat` (2–60 karakter) masih diterima apa adanya."
        ),
        examples=[["sen", "sel", "rab", "kam", "jum"]],
    )
    departure_time: str = Field(
        default="06:45", min_length=4, max_length=10, description="Jam berangkat `HH:MM` (WIB).", examples=["06:45"]
    )
    segments: Optional[List[SegmentPoint]] = Field(default=None, description=SEGMENTS_DOC, examples=[None])
    origin_label: Optional[str] = Field(default=None, max_length=80, description="Nama tempat asal untuk tampilan.", examples=["Antapani"])
    dest_label: Optional[str] = Field(default=None, max_length=80, description="Nama tempat tujuan untuk tampilan.", examples=["ITB Ganesha"])

    @field_validator("days")
    @classmethod
    def normalize_days(cls, v):
        if isinstance(v, list):
            if not v:
                raise ValueError("Pilih minimal satu hari")
            chosen = set(v)
            return ",".join(c for c in DAY_CODES if c in chosen)
        v = v.strip()
        if not 2 <= len(v) <= 60:
            raise ValueError("days harus 2-60 karakter")
        return v


class RouteRiskPostReq(BaseModel):
    from_lat: float = Field(ge=-90, le=90, description="Lintang titik asal.", examples=[-6.9158])
    from_lon: float = Field(ge=-180, le=180, description="Bujur titik asal.", examples=[107.6611])
    to_lat: float = Field(ge=-90, le=90, description="Lintang titik tujuan.", examples=[-6.8915])
    to_lon: float = Field(ge=-180, le=180, description="Bujur titik tujuan.", examples=[107.6107])
    segments: Optional[List[SegmentPoint]] = Field(default=None, description=SEGMENTS_DOC, examples=SEGMENTS_CONTOH)


ID_RUTE = dict(description="ID rute rutin milik pengguna yang login.", examples=[5])
GALAT_RUTE = galat({**GALAT_JWT, 404: "Rute rutin tidak ditemukan"})


@router.get(
    "/commutes",
    summary="Daftar rute rutin milik pengguna login",
    responses={**sukses(CommuteListOut), **galat(GALAT_JWT)},
)
def list_commutes(
    include_risk: bool = Query(
        False, description="`true` = sertakan penilaian risiko terkini (`risk`) per rute. Respons lebih lambat."
    ),
    user: dict = Depends(get_current_user),
):
    """
    Semua rute rutin milik pengguna, terbaru dulu.

    - Baca hari dari `days_list` (selalu kode hari), bukan `days` (bisa berformat lama).
    - `segments_json` berupa **string** JSON, bukan array; lakukan `JSON.parse` bila perlu.
    - Dengan `include_risk=true`, tiap rute memuat `risk` yang sama bentuknya dengan `GET /route-risk`.
      Penilaian ini tidak membuat peringatan; peringatan dibuat oleh `GET /commutes/{commute_id}/risk`.

    **Autentikasi:** `Authorization: Bearer <JWT>`.

    ```bash
    curl -H "Authorization: Bearer <JWT>" "https://lululala.stei.fun/api/commutes?include_risk=true"
    ```
    """
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM commute_routes WHERE user_id = ? ORDER BY id DESC",
            (user["user_id"],),
        ).fetchall()
    return {"total": len(rows), "items": [_commute_out(r, include_risk) for r in rows]}


def count_user_commutes(user_id: int) -> int:
    with get_db() as conn:
        return conn.execute("SELECT COUNT(*) FROM commute_routes WHERE user_id = ?", (user_id,)).fetchone()[0]


@router.post(
    "/commutes",
    status_code=201,
    summary="Simpan rute rutin baru",
    responses={**sukses(CommuteOut, 201, "Rute tersimpan."), **galat(GALAT_JWT)},
)
def create_commute(body: CommuteReq, user: dict = Depends(get_current_user)):
    """
    Menyimpan rute perjalanan rutin (asal, tujuan, hari, jam berangkat) milik pengguna.

    - `days` sebaiknya dikirim sebagai daftar kode hari, misalnya `["sen","rab","jum"]`; disimpan sebagai `"sen,rab,jum"`.
      Daftar kosong atau kode di luar `sen…min` ditolak `422`.
    - `segments` opsional; dengan jalur, penilaian risiko lebih akurat.
    - Rute baru dinilai otomatis setiap ada titik rawan baru yang Aktif; bila terdampak, peringatan muncul di `GET /alerts`.

    **Autentikasi:** `Authorization: Bearer <JWT>`.

    ```bash
    curl -X POST https://lululala.stei.fun/api/commutes \\
      -H "Authorization: Bearer <JWT>" -H "Content-Type: application/json" \\
      -d '{"name": "Antapani -> ITB Ganesha", "origin_lat": -6.9158, "origin_lon": 107.6611,
           "dest_lat": -6.8915, "dest_lon": 107.6107, "days": ["sen","sel","rab","kam","jum"],
           "departure_time": "06:45", "origin_label": "Antapani", "dest_label": "ITB Ganesha"}'
    ```
    """
    seg_json = json.dumps([s.model_dump() for s in body.segments]) if body.segments else None
    with get_db() as conn:
        cur = conn.execute(
            """
            INSERT INTO commute_routes
            (user_id, name, origin_lat, origin_lon, dest_lat, dest_lon, days, departure_time, segments_json,
             origin_label, dest_label)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                user["user_id"],
                body.name.strip(),
                body.origin_lat,
                body.origin_lon,
                body.dest_lat,
                body.dest_lon,
                body.days.strip(),
                body.departure_time.strip(),
                seg_json,
                (body.origin_label or "").strip() or None,
                (body.dest_label or "").strip() or None,
            ),
        )
        row = conn.execute("SELECT * FROM commute_routes WHERE id = ?", (cur.lastrowid,)).fetchone()
    return _commute_out(row)


@router.put(
    "/commutes/{commute_id}",
    summary="Perbarui rute rutin milik sendiri",
    responses={**sukses(CommuteOut), **GALAT_RUTE},
)
def update_commute(body: CommuteReq, commute_id: int = Path(**ID_RUTE), user: dict = Depends(get_current_user)):
    """
    **Mengganti seluruh isi** rute dengan body yang dikirim (bukan pembaruan sebagian).
    Field yang tidak dikirim kembali ke nilai bawaan: `days` → `"Senin-Jumat"`, `departure_time` → `"06:45"`,
    `segments`/`origin_label`/`dest_label` → `null`. Kirim ulang semua field yang ingin dipertahankan.

    Rute milik pengguna lain dibalas `404`.

    **Autentikasi:** `Authorization: Bearer <JWT>`.

    ```bash
    curl -X PUT https://lululala.stei.fun/api/commutes/5 \\
      -H "Authorization: Bearer <JWT>" -H "Content-Type: application/json" \\
      -d '{"name": "Antapani -> ITB Ganesha", "origin_lat": -6.9158, "origin_lon": 107.6611,
           "dest_lat": -6.8915, "dest_lon": 107.6107, "days": ["sab","min"], "departure_time": "08:00"}'
    ```
    """
    seg_json = json.dumps([s.model_dump() for s in body.segments]) if body.segments else None
    with get_db() as conn:
        existing = conn.execute(
            "SELECT id FROM commute_routes WHERE id = ? AND user_id = ?",
            (commute_id, user["user_id"]),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Rute rutin tidak ditemukan")
        conn.execute(
            """
            UPDATE commute_routes
            SET name=?, origin_lat=?, origin_lon=?, dest_lat=?, dest_lon=?, days=?, departure_time=?, segments_json=?,
                origin_label=?, dest_label=?
            WHERE id=?
            """,
            (
                body.name.strip(),
                body.origin_lat,
                body.origin_lon,
                body.dest_lat,
                body.dest_lon,
                body.days.strip(),
                body.departure_time.strip(),
                seg_json,
                (body.origin_label or "").strip() or None,
                (body.dest_label or "").strip() or None,
                commute_id,
            ),
        )
        row = conn.execute("SELECT * FROM commute_routes WHERE id = ?", (commute_id,)).fetchone()
    return _commute_out(row)


@router.delete(
    "/commutes/{commute_id}",
    summary="Hapus rute rutin milik sendiri",
    responses={**sukses(DeletedOut), **GALAT_RUTE},
)
def delete_commute(commute_id: int = Path(**ID_RUTE), user: dict = Depends(get_current_user)):
    """
    Menghapus rute secara permanen. Rute milik pengguna lain atau yang sudah terhapus dibalas `404`.
    Peringatan lama untuk rute ini tetap ada di `GET /alerts`.

    **Autentikasi:** `Authorization: Bearer <JWT>`.

    ```bash
    curl -X DELETE -H "Authorization: Bearer <JWT>" https://lululala.stei.fun/api/commutes/5
    ```
    """
    with get_db() as conn:
        cur = conn.execute(
            "DELETE FROM commute_routes WHERE id = ? AND user_id = ?",
            (commute_id, user["user_id"]),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Rute rutin tidak ditemukan")
    return {"deleted": True, "id": commute_id}


@router.get(
    "/commutes/{commute_id}/risk",
    summary="Nilai risiko rute rutin & buat peringatan bila Waspada/Hindari",
    responses={**sukses(CommuteRiskOut), **GALAT_RUTE},
)
def get_commute_risk(commute_id: int = Path(**ID_RUTE), user: dict = Depends(get_current_user)):
    """
    Menilai risiko rute rutin saat ini (rumus sama dengan `GET /route-risk`, memakai `segments` rute bila ada).

    Bila hasilnya **Waspada** atau **Hindari**, sebuah peringatan disimpan ke `GET /alerts`.
    Peringatan yang sama persis tidak dicatat ulang dalam 60 detik.

    **Autentikasi:** `Authorization: Bearer <JWT>`.

    ```bash
    curl -H "Authorization: Bearer <JWT>" https://lululala.stei.fun/api/commutes/5/risk
    ```
    """
    with get_db() as conn:
        route = conn.execute(
            "SELECT * FROM commute_routes WHERE id = ? AND user_id = ?",
            (commute_id, user["user_id"]),
        ).fetchone()
        if not route:
            raise HTTPException(status_code=404, detail="Rute rutin tidak ditemukan")
        segments = json.loads(route["segments_json"]) if route["segments_json"] else None
        result = evaluate_route_risk(
            route["origin_lat"],
            route["origin_lon"],
            route["dest_lat"],
            route["dest_lon"],
            segments,
        )
        _record_alert_if_needed(conn, user["user_id"], commute_id, route["name"], result)
    return {"commute_id": commute_id, "route_name": route["name"], **result}


@router.get(
    "/alerts",
    summary="Daftar peringatan perjalanan milik pengguna login",
    responses={**sukses(AlertListOut), **galat(GALAT_JWT)},
)
def list_alerts(user: dict = Depends(get_current_user)):
    """
    Maksimal 30 peringatan terbaru untuk rute rutin pengguna. Peringatan dibuat saat:

    - pengguna membuka `GET /commutes/{commute_id}/risk` dan hasilnya Waspada/Hindari, atau
    - sistem menerbitkan titik rawan Aktif (event `TitikRawanAktif`) yang membuat rute pengguna Waspada/Hindari.

    **Autentikasi:** `Authorization: Bearer <JWT>`.

    ```bash
    curl -H "Authorization: Bearer <JWT>" https://lululala.stei.fun/api/alerts
    ```
    """
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM alerts WHERE user_id = ? ORDER BY id DESC LIMIT 30",
            (user["user_id"],),
        ).fetchall()
    return {"total": len(rows), "items": [dict(r) for r in rows]}


GALAT_ROUTE_RISK = galat({**GALAT_KEY_MITRA, 400: "Format koordinat harus lat,lon"})


@router.get(
    "/route-risk",
    tags=[TAG_MITRA],
    summary="Penilaian risiko rute publik via corridor fallback (X-API-Key)",
    responses={**sukses(RiskOut), **GALAT_ROUTE_RISK},
)
def public_route_risk_get(
    from_coord: str = Query(
        ...,
        alias="from",
        description="Koordinat asal, format **`lat,lon`**.",
        openapi_examples={"antapani": {"summary": "Antapani", "value": "-6.9158,107.6611"}},
    ),
    to_coord: str = Query(
        ...,
        alias="to",
        description="Koordinat tujuan, format **`lat,lon`**.",
        openapi_examples={"itb": {"summary": "ITB Ganesha", "value": "-6.8915,107.6107"}},
    ),
    _: str = Depends(require_api_key),
):
    """
    **Endpoint utama untuk mitra.** Menilai seberapa berisiko perjalanan dari titik asal ke tujuan saat ini.

    Dihitung dari titik rawan **Aktif** dalam **500 m** dari garis lurus asal–tujuan (`corridor_fallback`)
    ditambah faktor hujan:

    `risk_score = Σ (severity × 0,5 × confidence_score) + weather_factor`

    | `risk_level` | Syarat |
    |---|---|
    | `Hindari` | skor ≥ 2,5 |
    | `Waspada` | skor ≥ 1,0 atau `weather_factor` ≥ 0,8 |
    | `Aman` | selain itu |

    `causes` berisi titik rawan penyebabnya (kosong bila Aman tanpa titik rawan). Untuk rute berbelok,
    pakai `POST /route-risk` dengan `segments` agar hasil lebih akurat.

    **Autentikasi:** `X-API-Key` **wajib**.

    ```bash
    curl -H "X-API-Key: <API_KEY>" \\
      "https://lululala.stei.fun/api/route-risk?from=-6.9158,107.6611&to=-6.8915,107.6107"
    ```
    """
    try:
        o_lat, o_lon = [float(x.strip()) for x in from_coord.split(",")]
        d_lat, d_lon = [float(x.strip()) for x in to_coord.split(",")]
    except ValueError:
        raise HTTPException(status_code=400, detail="Format koordinat harus lat,lon")
    return evaluate_route_risk(o_lat, o_lon, d_lat, d_lon, None)


@router.post(
    "/route-risk",
    tags=[TAG_MITRA],
    summary="Penilaian risiko rute publik dengan segmen opsional (X-API-Key)",
    responses={**sukses(RiskOut), **galat(GALAT_KEY_MITRA)},
)
def public_route_risk_post(body: RouteRiskPostReq, _: str = Depends(require_api_key)):
    """
    Sama dengan `GET /route-risk`, tetapi bisa menyertakan **jalur sebenarnya** (`segments`), misalnya
    hasil OSRM atau Google Directions.

    - Dengan ≥ 2 titik `segments`: dihitung titik rawan Aktif dalam **300 m** dari jalur itu (`matching_mode: segments`).
    - Tanpa `segments` atau hanya 1 titik: sama dengan GET, garis lurus asal–tujuan radius 500 m (`corridor_fallback`).
    - Koordinat di luar rentang (lat ±90, lon ±180) ditolak `422`.

    **Autentikasi:** `X-API-Key` **wajib**.

    ```bash
    curl -X POST https://lululala.stei.fun/api/route-risk \\
      -H "X-API-Key: <API_KEY>" -H "Content-Type: application/json" \\
      -d '{"from_lat": -6.9158, "from_lon": 107.6611, "to_lat": -6.8915, "to_lon": 107.6107,
           "segments": [{"lat": -6.9158, "lon": 107.6611}, {"lat": -6.9110, "lon": 107.6480},
                        {"lat": -6.8915, "lon": 107.6107}]}'
    ```
    """
    segs = [s.model_dump() for s in body.segments] if body.segments else None
    return evaluate_route_risk(body.from_lat, body.from_lon, body.to_lat, body.to_lon, segs)
