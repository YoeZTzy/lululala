"""Teks & skema dokumentasi OpenAPI (Swagger /api/docs, ReDoc /api/redoc).

Skema respons di sini hanya untuk dokumentasi (dipasang lewat `responses=`), tidak memfilter
atau memvalidasi respons endpoint, sehingga bentuk respons yang sudah dipakai klien tidak berubah.
"""
from typing import List, Literal, Optional
from pydantic import BaseModel, Field

BASE_URL = "https://lululala.stei.fun/api"

TAG_MITRA = "Mitra (Kelompok Lain)"

API_DESCRIPTION = f"""
**LintasSiaga** adalah microservice Kelompok Lululala (K01) untuk **pemantauan kondisi jalan** dan
**penilaian risiko perjalanan rutin** komuter di **Kota Bandung**. Warga melaporkan genangan, banjir,
macet parah, jalan rusak, atau kecelakaan. Laporan yang berdekatan digabung menjadi **titik rawan**.
Titik rawan itu lalu dipakai untuk menilai apakah sebuah rute *Aman*, *Waspada*, atau sebaiknya *Hindari*.

- **Base URL:** `{BASE_URL}`
- **Swagger UI:** `{BASE_URL}/docs` · **ReDoc:** `{BASE_URL}/redoc` · **Spesifikasi OpenAPI (JSON):** `{BASE_URL}/openapi.json`
  (bisa di-*import* ke Postman/Insomnia)

---

## Mulai cepat (untuk kelompok lain)

1. **Minta API key** ke Kelompok Lululala. Satu key per kelompok.
2. **Cek layanan hidup:** `GET /health` (tanpa key).
3. **Nilai risiko sebuah rute:**

```bash
curl -H "X-API-Key: <API_KEY_KELOMPOKMU>" \\
  "{BASE_URL}/route-risk?from=-6.9158,107.6611&to=-6.8915,107.6107"
```

JavaScript (`fetch`):

```js
const res = await fetch(
  "{BASE_URL}/route-risk?from=-6.9158,107.6611&to=-6.8915,107.6107",
  {{ headers: {{ "X-API-Key": "<API_KEY_KELOMPOKMU>" }} }}
);
if (!res.ok) throw new Error((await res.json()).detail);
const risiko = await res.json(); // {{ risk_level, risk_score, weather_factor, matching_mode, causes }}
```

Python (`requests`):

```python
import requests
r = requests.get(
    "{BASE_URL}/route-risk",
    params={{"from": "-6.9158,107.6611", "to": "-6.8915,107.6107"}},
    headers={{"X-API-Key": "<API_KEY_KELOMPOKMU>"}},
    timeout=10,
)
r.raise_for_status()
print(r.json()["risk_level"])  # "Aman" | "Waspada" | "Hindari"
```

Di Swagger ini, tekan tombol **Authorize**, isi key/token, lalu pakai **Try it out** pada endpoint mana pun.

---

## Endpoint untuk mitra

| Endpoint | Kegunaan | Autentikasi |
|---|---|---|
| `GET /route-risk` | Risiko rute dari titik asal ke tujuan (garis lurus) | `X-API-Key` **wajib** |
| `POST /route-risk` | Risiko rute dengan jalur (*segments*) yang lebih akurat | `X-API-Key` **wajib** |
| `GET /hazards` | Daftar titik rawan aktif/mereda, bisa dibatasi *bbox* | `X-API-Key` opsional |
| `GET /summary` | Ringkasan kondisi jalan Kota Bandung | `X-API-Key` opsional |
| `GET /cities/{{kota}}/summary` | Ringkasan per kota (saat ini hanya `bandung`) | `X-API-Key` opsional |
| `GET /health` | Cek layanan hidup | tanpa autentikasi |

Endpoint lain dipakai aplikasi mobile LintasSiaga dan butuh akun pengguna (JWT).

---

## Autentikasi

| Klien | Header | Cara mendapatkan |
|---|---|---|
| Kelompok lain (mitra) | `X-API-Key: <key>` | Diberikan oleh Kelompok Lululala |
| Pengguna aplikasi | `Authorization: Bearer <JWT>` | `POST /auth/login` atau `POST /auth/register`; berlaku 24 jam |
| Layanan ingest internal | `X-Internal-Key: <key>` | Hanya untuk layanan integrasi LintasSiaga, **tidak** dibagikan |

- Pada endpoint dengan key **opsional**, permintaan tanpa key tetap dilayani, tetapi key yang **salah** ditolak `401`.
- **Akun demo** untuk mencoba endpoint JWT: `demo@lululala.id` / `Demo1234!`.

---

## Konvensi data

- **Format:** JSON UTF-8. Kirim `Content-Type: application/json` untuk body.
- **Koordinat:** derajat desimal WGS84. Parameter teks memakai urutan **`lat,lon`**, misalnya `-6.9158,107.6611`.
- **Bounding box (`bbox`):** urutan **`min_lon,min_lat,max_lon,max_lat`**. Urutannya **lon dulu**, kebalikan dari parameter koordinat.
  Contoh Kota Bandung: `107.55,-6.97,107.70,-6.85`.
- **Waktu:** ISO 8601 dengan zona UTC, misalnya `2026-12-01T03:15:00.123456+00:00`. Waktu Bandung (WIB) = UTC+7.
- **Jarak:** meter. **Skor kepercayaan:** 0–1.
- Field yang tidak berlaku bernilai `null` (bukan dihilangkan).

---

## Istilah domain

**Laporan** adalah laporan warga atau laporan resmi PetaBencana.id tentang satu kejadian di satu titik.

- `incident_type`: `genangan`, `banjir`, `macet_parah`, `jalan_rusak`, `kecelakaan`.
- `severity` (keparahan): 1 (sangat ringan) sampai 5 (sangat berat). Aplikasi memakai Ringan = 2, Sedang = 3, Berat = 5.
- Laporan warga berlaku **3 jam**, laporan resmi **4 jam**. Setelah itu laporan tidak aktif dan identitas pelapornya dihapus.

**Skor kepercayaan (`confidence_score`)** menunjukkan seberapa yakin sistem bahwa kejadian itu nyata.

| Peristiwa | Pengaruh |
|---|---|
| Laporan warga baru | mulai 0,45 (0,60 untuk genangan/banjir saat hujan deras, `weather_factor` ≥ 0,5) |
| Laporan resmi PetaBencana.id | mulai 0,85 |
| Konfirmasi warga lain | +0,20 |
| Bantahan warga lain | −0,25 |
| Waktu berlalu | −0,08 per jam sejak laporan dibuat |

**Titik rawan (hazard)** adalah gabungan laporan aktif berjenis sama dalam radius **300 m**.
Skornya = skor laporan anggota tertinggi + bonus 0,10 per laporan tambahan (maksimal +0,20, hanya bila skor tertinggi ≥ 0,35).

| Status | Skor | Keterangan |
|---|---|---|
| `Aktif` | ≥ 0,60 | Dipakai dalam penilaian risiko rute |
| `Mereda` | 0,35 – <0,60 | Masih tampil di `/hazards`, tidak dihitung dalam risiko rute |
| `Selesai` | < 0,35 | Tidak tampil lagi |

Titik rawan baru hanya terbentuk saat skornya mencapai 0,60. Satu laporan warga (0,45) belum menjadi titik rawan
sampai dikonfirmasi warga lain atau ada laporan sejenis di dekatnya.

**Risiko rute** dihitung dari titik rawan `Aktif` di dekat rute ditambah faktor cuaca:

`risk_score = Σ (severity × 0,5 × confidence_score) + weather_factor`

| `risk_level` | Syarat |
|---|---|
| `Hindari` | `risk_score` ≥ 2,5 |
| `Waspada` | `risk_score` ≥ 1,0, **atau** `weather_factor` ≥ 0,8 |
| `Aman` | selain itu |

- `matching_mode = corridor_fallback`: dihitung titik rawan dalam **500 m** dari garis lurus asal–tujuan.
- `matching_mode = segments`: bila dikirim ≥ 2 titik jalur, dihitung titik rawan dalam **300 m** dari jalur itu.
- `weather_factor` = curah hujan terkini (mm) ÷ 10, maksimal 1,2. Data hujan berasal dari Open-Meteo.

---

## Format galat

Semua galat berbentuk `{{"detail": "<pesan berbahasa Indonesia>"}}`, kecuali `422` yang `detail`-nya berupa daftar field yang salah.

| Kode | Arti | Contoh `detail` |
|---|---|---|
| `400` | Permintaan tidak masuk akal | `Format koordinat harus lat,lon` |
| `401` | Key/token tidak ada, salah, atau kedaluwarsa | `API key mitra tidak valid` |
| `404` | Data tidak ditemukan atau bukan milikmu | `Titik rawan tidak ditemukan` |
| `409` | Bentrok dengan data yang ada | `Email sudah terdaftar` |
| `422` | Body/parameter tidak lolos validasi | `[{{"type": "missing", "loc": ["body", "lat"], "msg": "Field required", "input": {{}}}}]` |
| `429` | Batas aplikasi tercapai | `Batas maksimal 5 laporan per jam tercapai` |
| `503` | Terlalu banyak permintaan ke gateway (lihat batasan) | halaman galat Nginx, bukan JSON |

Pada `422`, `loc` menunjukkan letak kesalahan, misalnya `["body", "days", 0]` atau `["query", "from"]`.

---

## Batasan

- Cakupan data hanya **Kota Bandung**.
- Gateway membatasi **10 permintaan/detik per IP** (lonjakan sampai 20). Lebih dari itu dibalas `503`. Beri jeda lalu ulangi.
- Data bisa kosong saat tidak ada laporan aktif. Itu bukan galat.
- Versi API: **1.0.0**. Perubahan yang merusak kompatibilitas akan diberi versi baru.
"""

TAGS_METADATA = [
    {
        "name": "Sistem",
        "description": "Status layanan.",
    },
    {
        "name": TAG_MITRA,
        "description": (
            "**Mulai dari sini bila kamu dari kelompok lain.** Endpoint yang terbuka untuk mitra dengan header `X-API-Key`. "
            "Endpoint yang sama juga tampil di grup bounded context-nya."
        ),
    },
    {
        "name": "Identitas & Akses",
        "description": "Registrasi, login, dan profil pengguna aplikasi. Menghasilkan JWT untuk endpoint lain.",
    },
    {
        "name": "Pemantauan Kondisi Jalan",
        "description": (
            "Laporan warga, konfirmasi/bantahan, titik rawan, dan ringkasan kota. "
            "Endpoint `[Internal]` hanya untuk layanan integrasi LintasSiaga."
        ),
    },
    {
        "name": "Risiko Perjalanan",
        "description": "Rute rutin pengguna, penilaian risiko rute, dan peringatan perjalanan.",
    },
]

# ---------------------------------------------------------------------------
# Galat
# ---------------------------------------------------------------------------

DESKRIPSI_GALAT = {
    400: "Permintaan tidak masuk akal (format atau aturan bisnis).",
    401: "Key/token tidak ada, salah, atau kedaluwarsa.",
    404: "Data tidak ditemukan.",
    409: "Bentrok dengan data yang sudah ada.",
    429: "Batas aplikasi tercapai.",
}


class Galat(BaseModel):
    detail: str = Field(description="Pesan galat berbahasa Indonesia, aman ditampilkan ke pengguna.")


def galat(pesan: dict) -> dict:
    """{kode: contoh detail} -> nilai `responses=` FastAPI."""
    return {
        kode: {
            "model": Galat,
            "description": DESKRIPSI_GALAT[kode],
            "content": {"application/json": {"example": {"detail": detail}}},
        }
        for kode, detail in pesan.items()
    }


def sukses(model, kode: int = 200, keterangan: str = "Berhasil.") -> dict:
    return {kode: {"model": model, "description": keterangan}}


GALAT_JWT = {401: "Token JWT tidak valid atau kedaluwarsa"}
GALAT_KEY_MITRA = {401: "API key mitra tidak valid"}
GALAT_BBOX = {400: "Format bbox harus min_lon,min_lat,max_lon,max_lat"}

# ---------------------------------------------------------------------------
# Skema respons (dokumentasi)
# ---------------------------------------------------------------------------

JenisKejadian = Literal["genangan", "banjir", "macet_parah", "jalan_rusak", "kecelakaan"]
LevelRisiko = Literal["Aman", "Waspada", "Hindari"]
WAKTU = "2026-12-01T03:15:00.123456+00:00"


class HealthOut(BaseModel):
    status: str = Field(description="`ok` bila layanan hidup.", examples=["ok"])
    service: str = Field(examples=["lululala-core"])
    version: str = Field(examples=["1.0.0"])
    city: str = Field(description="Kota cakupan data.", examples=["Bandung"])
    bounded_contexts: List[str] = Field(examples=[["iam", "monitoring", "risk"]])


class UserOut(BaseModel):
    id: int = Field(examples=[1])
    name: str = Field(examples=["Komuter Demo"])
    email: str = Field(examples=["demo@lululala.id"])


class AuthOut(BaseModel):
    access_token: str = Field(
        description="JWT. Kirim sebagai `Authorization: Bearer <access_token>`. Berlaku 24 jam.",
        examples=["eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.abc"],
    )
    token_type: str = Field(examples=["bearer"])
    user: UserOut


class ProfileOut(UserOut):
    created_at: str = Field(description="Waktu akun dibuat (ISO 8601 UTC).", examples=[WAKTU])


class StatsOut(BaseModel):
    reports: int = Field(description="Total laporan yang pernah dikirim pengguna.", examples=[4])
    votes: int = Field(description="Total konfirmasi + bantahan yang pernah diberikan.", examples=[7])
    commutes: int = Field(description="Jumlah rute rutin tersimpan.", examples=[2])


class MeOut(ProfileOut):
    stats: StatsOut


class WeatherOut(BaseModel):
    rain_mm: float = Field(description="Curah hujan terkini (mm).", examples=[3.0])
    weather_factor: float = Field(description="Faktor cuaca = rain_mm ÷ 10, maksimal 1,2.", examples=[0.3])
    recorded_at: Optional[str] = Field(description="Waktu data hujan dicatat (ISO 8601 UTC).", examples=[WAKTU])


class ReportItem(BaseModel):
    id: int = Field(examples=[12])
    source: Literal["citizen", "petabencana"] = Field(description="`citizen` = warga, `petabencana` = laporan resmi.")
    incident_type: JenisKejadian
    severity: int = Field(description="Keparahan 1–5.", examples=[3])
    lat: float = Field(examples=[-6.8935])
    lon: float = Field(examples=[107.5906])
    description: Optional[str] = Field(examples=["Genangan sekitar 20 cm di Jl. Dr. Djunjunan"])
    confidence_score: float = Field(description="Skor kepercayaan saat ini (sudah dikurangi peluruhan waktu).", examples=[0.41])
    confirmations: int = Field(description="Jumlah konfirmasi warga lain.", examples=[1])
    disputes: int = Field(description="Jumlah bantahan warga lain.", examples=[0])
    is_mine: bool = Field(description="`true` bila laporan ini milik pengguna yang login.")
    my_vote: Optional[Literal["confirmation", "dispute"]] = Field(description="Tanggapan pengguna yang login, `null` bila belum.")
    created_at: str = Field(examples=[WAKTU])
    expires_at: str = Field(description="Laporan tidak aktif lagi setelah waktu ini.", examples=["2026-12-01T06:15:00.123456+00:00"])
    hazard_id: Optional[int] = Field(description="Titik rawan tempat laporan ini tergabung, `null` bila belum.", examples=[3])


class ReportListOut(BaseModel):
    total: int = Field(examples=[1])
    items: List[ReportItem]


class ReportCreatedOut(BaseModel):
    id: int = Field(examples=[13])
    incident_type: JenisKejadian
    severity: int = Field(examples=[3])
    confidence_score: float = Field(description="Skor awal: 0,45, atau 0,60 untuk genangan/banjir saat hujan deras.", examples=[0.45])
    expires_at: str = Field(examples=["2026-12-01T06:15:00.123456+00:00"])
    hazard_id: Optional[int] = Field(
        description="Titik rawan yang menampung laporan ini; `null` bila skornya belum cukup membentuk titik rawan.",
        examples=[None],
    )


class VoteOut(BaseModel):
    report_id: int = Field(examples=[12])
    vote_type: Literal["confirmation", "dispute"]
    confidence_score: float = Field(description="Skor laporan setelah tanggapan.", examples=[0.65])
    emitted_events: List[str] = Field(
        description="Domain event yang diterbitkan, misalnya `TitikRawanAktif` saat laporan membentuk titik rawan aktif.",
        examples=[["TitikRawanAktif"]],
    )


class HazardItem(BaseModel):
    id: int = Field(examples=[3])
    incident_type: JenisKejadian
    severity: int = Field(description="Keparahan tertinggi di antara laporan anggota (1–5).", examples=[4])
    lat: float = Field(description="Pusat titik rawan.", examples=[-6.911])
    lon: float = Field(examples=[107.648])
    confidence_score: float = Field(description="Skor titik rawan (0–1).", examples=[0.71])
    status: Literal["Aktif", "Mereda"] = Field(description="`Aktif` ≥ 0,60; `Mereda` 0,35–0,60.")
    report_count: int = Field(description="Jumlah laporan aktif yang tergabung.", examples=[2])
    updated_at: str = Field(description="Terakhir kali titik rawan dihitung ulang karena laporan/tanggapan.", examples=[WAKTU])
    last_report_at: Optional[str] = Field(description="Waktu laporan anggota terbaru, `null` bila tak ada yang aktif.", examples=[WAKTU])


class HazardListOut(BaseModel):
    city: str = Field(examples=["Bandung"])
    total: int = Field(examples=[1])
    hazards: List[HazardItem] = Field(description="Urut skor tertinggi dulu.")


class HazardReport(BaseModel):
    id: int = Field(examples=[12])
    source: Literal["citizen", "petabencana"]
    incident_type: JenisKejadian
    severity: int = Field(examples=[4])
    description: Optional[str] = Field(examples=["Macet parah di Jl. Terusan Jakarta"])
    confidence_score: float = Field(examples=[0.71])
    confirmations: int = Field(examples=[1])
    disputes: int = Field(examples=[0])
    is_mine: bool = Field(description="Selalu `false` tanpa JWT.")
    my_vote: Optional[Literal["confirmation", "dispute"]] = Field(description="Selalu `null` tanpa JWT.")
    active: bool = Field(description="`false` bila laporan sudah kedaluwarsa (tetap ditampilkan sebagai riwayat).")
    created_at: str = Field(examples=[WAKTU])
    expires_at: str = Field(examples=["2026-12-01T06:15:00.123456+00:00"])


class HazardDetailOut(HazardItem):
    status: Literal["Aktif", "Mereda", "Selesai"] = Field(description="Bisa `Selesai` bila titik rawan sudah meluruh.")
    weather: Optional[WeatherOut] = Field(description="Data hujan terkini.")
    reports: List[HazardReport] = Field(description="Laporan anggota, terbaru dulu. Tanpa identitas pelapor.")
    target_report_id: Optional[int] = Field(
        description="Laporan yang sebaiknya dikonfirmasi/dibantah: laporan aktif terbaru yang bukan milik pengguna. "
        "`null` bila tidak ada.",
        examples=[12],
    )


class SummaryOut(BaseModel):
    city: str = Field(examples=["Bandung"])
    active_hazards: int = Field(description="Jumlah titik rawan berstatus Aktif.", examples=[3])
    easing_hazards: int = Field(description="Jumlah titik rawan berstatus Mereda.", examples=[1])
    active_reports: int = Field(description="Jumlah laporan yang belum kedaluwarsa.", examples=[6])
    reporters_today: int = Field(
        description="Perkiraan jumlah warga yang melapor sejak 00:00 WIB hari ini (bisa sedikit lebih tinggi dari aslinya).",
        examples=[4],
    )
    weather: WeatherOut
    updated_at: str = Field(description="Waktu ringkasan dihitung.", examples=[WAKTU])


class RiskOut(BaseModel):
    risk_level: LevelRisiko
    risk_score: float = Field(description="Σ(severity × 0,5 × confidence_score) + weather_factor.", examples=[1.72])
    weather_factor: float = Field(description="Faktor cuaca yang ikut dijumlahkan.", examples=[0.3])
    matching_mode: Literal["segments", "corridor_fallback"] = Field(
        description="`segments` (≤ 300 m dari jalur yang dikirim) atau `corridor_fallback` (≤ 500 m dari garis lurus asal–tujuan)."
    )
    causes: List[HazardItem] = Field(description="Titik rawan Aktif yang dekat rute, yang membentuk skor.")


class CommuteRiskOut(RiskOut):
    commute_id: int = Field(examples=[5])
    route_name: str = Field(examples=["Antapani -> ITB Ganesha"])


class CommuteOut(BaseModel):
    id: int = Field(examples=[5])
    user_id: int = Field(examples=[1])
    name: str = Field(examples=["Antapani -> ITB Ganesha"])
    origin_lat: float = Field(examples=[-6.9158])
    origin_lon: float = Field(examples=[107.6611])
    dest_lat: float = Field(examples=[-6.8915])
    dest_lon: float = Field(examples=[107.6107])
    days: str = Field(
        description="Hari berangkat seperti disimpan: kode `sen,sel,...` (format baru) atau teks lama seperti `Senin-Jumat`.",
        examples=["sen,sel,rab,kam,jum"],
    )
    days_list: List[Literal["sen", "sel", "rab", "kam", "jum", "sab", "min"]] = Field(
        description="`days` yang sudah diurai menjadi kode hari, urut Senin–Minggu. Pakai field ini, bukan `days`.",
        examples=[["sen", "sel", "rab", "kam", "jum"]],
    )
    departure_time: str = Field(description="Jam berangkat `HH:MM` (WIB).", examples=["06:45"])
    segments_json: Optional[str] = Field(
        description="Jalur rute sebagai **string JSON** `[{\"lat\":..,\"lon\":..}, ...]`, `null` bila tanpa jalur.",
        examples=[None],
    )
    origin_label: Optional[str] = Field(description="Nama tempat asal.", examples=["Antapani"])
    dest_label: Optional[str] = Field(description="Nama tempat tujuan.", examples=["ITB Ganesha"])


class CommuteWithRisk(CommuteOut):
    risk: Optional[RiskOut] = Field(default=None, description="Hanya ada bila `include_risk=true`.")


class CommuteListOut(BaseModel):
    total: int = Field(examples=[1])
    items: List[CommuteWithRisk] = Field(description="Rute terbaru dulu.")


class DeletedOut(BaseModel):
    deleted: bool = Field(examples=[True])
    id: int = Field(examples=[5])


class AlertItem(BaseModel):
    id: int = Field(examples=[9])
    user_id: int = Field(examples=[1])
    commute_id: int = Field(description="Rute rutin yang terdampak.", examples=[5])
    risk_level: Literal["Waspada", "Hindari"]
    message: str = Field(examples=["Rute 'Antapani -> ITB Ganesha' berstatus Waspada (skor 1.72, 1 titik rawan aktif)."])
    created_at: str = Field(examples=[WAKTU])


class AlertListOut(BaseModel):
    total: int = Field(examples=[1])
    items: List[AlertItem] = Field(description="Maksimal 30 peringatan terbaru.")


class WeatherIngestOut(WeatherOut):
    recorded_at: str = Field(examples=[WAKTU])


class OfficialIngestOut(BaseModel):
    id: int = Field(examples=[14])
    source: Literal["petabencana"]
    confidence_score: float = Field(examples=[0.85])
    emitted_events: List[str] = Field(examples=[["TitikRawanAktif"]])


# ---------------------------------------------------------------------------
# Parameter bersama
# ---------------------------------------------------------------------------

BBOX_DOC = dict(
    description=(
        "Batasi hasil ke kotak peta. Urutan **`min_lon,min_lat,max_lon,max_lat`** (lon dulu). "
        "Kosongkan untuk seluruh Kota Bandung."
    ),
    openapi_examples={
        "kosong": {"summary": "Tanpa filter (seluruh Bandung)", "value": ""},
        "bandung": {"summary": "Kotak Kota Bandung", "value": "107.55,-6.97,107.70,-6.85"},
        "pasteur": {"summary": "Sekitar Pasteur", "value": "107.58,-6.90,107.60,-6.88"},
    },
)
