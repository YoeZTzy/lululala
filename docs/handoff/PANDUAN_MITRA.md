# Panduan Integrasi API & Kesepakatan Tertulis — Kelompok Lululala (K01)

Dokumen ini berisi:
1. **Pesan siap kirim** untuk kelompok mitra (**SetaraSehat** & **JejakNusantara**) terkait cara mengakses microservice Lululala.
2. **Tabel Kesepakatan Tertulis Integrasi (Tugas 3 II3160 TST)** dua arah yang siap disalin ke `README` kedua kelompok.

> **Keamanan:** Dokumen ini sengaja **tidak** mencantumkan nilai mentah `X-API-Key`, `X-Internal-Key`, atau token Cloudflare. API key unik per kelompok dikirimkan secara terpisah melalui pesan privat ke PIC masing-masing kelompok.

---

## 1. Pesan Siap Kirim untuk Kelompok Mitra

Halo tim **SetaraSehat** / **JejakNusantara**, berikut panduan ringkas integrasi API **Kelompok Lululala (K01)** — *Smart City & Mobility (Pemantauan Kondisi Jalan & Penilaian Risiko Rute Kota Bandung)*:

- **Base URL:** `https://lululala.stei.fun/api`
- **Swagger UI (interaktif):** `https://lululala.stei.fun/api/docs`
- **ReDoc:** `https://lululala.stei.fun/api/redoc`
- **OpenAPI JSON:** `https://lululala.stei.fun/api/openapi.json`

### Daftar Endpoint untuk Mitra

| Endpoint | Kegunaan | Autentikasi |
|---|---|---|
| `GET /health` | Cek ketersediaan layanan (`{"status": "ok"}`) | Publik (tanpa key) |
| `GET /route-risk` | Evaluasi risiko rute asal → tujuan (`Aman` / `Waspada` / `Hindari`) via koridor 500 m | **`X-API-Key` wajib** |
| `POST /route-risk` | Evaluasi risiko rute dengan titik jalur (`segments`, radius 300 m) | **`X-API-Key` wajib** |
| `GET /hazards` | Daftar titik rawan aktif/mereda di Kota Bandung (mendukung filter `bbox`) | `X-API-Key` opsional |
| `GET /summary` | Ringkasan kondisi jalan & cuaca terkini Kota Bandung | `X-API-Key` opsional |
| `GET /cities/bandung/summary` | Ringkasan per kota (saat ini hanya `bandung`; kota lain `404`) | `X-API-Key` opsional |

### Autentikasi (`X-API-Key`)
- Kirim header `X-API-Key: <API_KEY_KELOMPOK_ANDA>` (key unik kelompok telah dikirim melalui jalur privat).
- Key yang hilang pada endpoint wajib, atau key yang salah pada endpoint opsional, akan dibalas HTTP **`401`** (`{"detail": "API key mitra tidak valid"}`).

### Konvensi Koordinat (PENTING)
- **Parameter `from` & `to` (`/route-risk`):** format **`lat,lon`** (lintang dulu), contoh: `-6.9158,107.6611`.
- **Parameter `bbox` (`/hazards`):** format **`min_lon,min_lat,max_lon,max_lat`** (bujur dulu — kebalikan dari `from`/`to`), contoh Kota Bandung: `107.55,-6.97,107.70,-6.85`.
- **Format waktu:** ISO 8601 UTC (Bandung WIB = UTC+7).

### Contoh `curl`
```bash
# 1. Cek layanan aktif
curl https://lululala.stei.fun/api/health

# 2. Penilaian risiko rute (Antapani -> ITB Ganesha)
curl -H "X-API-Key: <API_KEY_KELOMPOK_ANDA>" \
  "https://lululala.stei.fun/api/route-risk?from=-6.9158,107.6611&to=-6.8915,107.6107"

# 3. Penilaian risiko rute dengan segments
curl -X POST https://lululala.stei.fun/api/route-risk \
  -H "X-API-Key: <API_KEY_KELOMPOK_ANDA>" \
  -H "Content-Type: application/json" \
  -d '{
    "from_lat": -6.9158, "from_lon": 107.6611,
    "to_lat": -6.8915, "to_lon": 107.6107,
    "segments": [
      {"lat": -6.9158, "lon": 107.6611},
      {"lat": -6.9110, "lon": 107.6480},
      {"lat": -6.8915, "lon": 107.6107}
    ]
  }'

# 4. Titik rawan aktif/mereda di Kota Bandung
curl -H "X-API-Key: <API_KEY_KELOMPOK_ANDA>" \
  "https://lululala.stei.fun/api/hazards?bbox=107.55,-6.97,107.70,-6.85"

# 5. Ringkasan kondisi jalan & cuaca Bandung
curl -H "X-API-Key: <API_KEY_KELOMPOK_ANDA>" \
  https://lululala.stei.fun/api/summary
```

### Aturan Rate Limit & Etika Pemanggilan STB
- Gateway Nginx membatasi **10 permintaan/detik per IP** (dengan lonjakan/*burst* maksimal **20**). Permintaan di atas batas akan dibalas HTTP **`503`** (halaman galat Nginx).
- Mohon gunakan **timeout 6–10 detik** dan **caching sisi klien** (mis. TTL 1–5 menit untuk `/hazards` dan `/summary`) agar tidak membebani STB Armbian.
- Data `/hazards` dapat kosong (`total: 0, hazards: []`) bila sedang tidak ada laporan aktif — itu normal, bukan galat.

Jika ada kendala konektivitas atau butuh rotasi key, silakan hubungi PIC Backend Lululala (**Ayus — 18224073**).

---

## 2. Tabel Kesepakatan Tertulis Integrasi (Siap Salin ke `README` Kedua Kelompok)

### A. Kesepakatan Lululala (K01 — Mobility) ↔ SetaraSehat (K01 — Health)

| Aspek | Lululala → SetaraSehat | SetaraSehat → Lululala |
|---|---|---|
| **Base URL** | `https://jinpachi.stei.fun/api` | `https://lululala.stei.fun/api` |
| **Endpoint yang Dipakai** | `GET /health`, `GET /auth/partner-check`, `GET /facilities`, `GET /facilities/{facility_id}/readiness`, `GET /articles` | `GET /health`, `GET /route-risk`, `POST /route-risk`, `GET /hazards`, `GET /summary` |
| **Autentikasi** | Publik untuk `/health`, `/facilities`, `/articles`; header `X-API-Key` untuk `/auth/partner-check` & `/facilities/{id}/readiness` (`401` kosong / `403` salah) | Header `X-API-Key` wajib untuk `/route-risk`, opsional untuk `/hazards` & `/summary` (`401` bila salah/kosong) |
| **Format Data & Koordinat** | JSON UTF-8; faskes memakai `latitude`/`longitude` WGS84; `bbox` format `min_lon,min_lat,max_lon,max_lat`; `readiness_score` (0–100) | JSON UTF-8; `/route-risk` memakai `from`/`to` format `lat,lon`; `bbox` format `min_lon,min_lat,max_lon,max_lat`; `risk_level`: `Aman` \| `Waspada` \| `Hindari` |
| **Batas Pemanggilan & Resilience** | Timeout 7 dtk; cache TTL 5 menit di layanan integrasi Lululala; fallback ke skor dasar `/facilities` atau data cadangan bila `401`/`403`/timeout | Maks **10 req/detik per IP** (`burst 20`, melebihi batas → HTTP `503`); disarankan timeout 6–10 dtk + cache lokal |
| **Tujuan Integrasi** | Menampilkan faskes terdekat & kesiapan layanan + artikel kesehatan yang dipadukan dengan risiko rute perjalanan Lululala | Memperkaya informasi akses menuju faskes dengan kondisi risiko jalan & cuaca Kota Bandung |
| **PIC / Kontak** | **SetaraSehat:** Abhin & Rafif | **Lululala:** Abdullah Ahmad Yusuf / Ayus (`18224073`), Sirojul Firdaus / Daus (`18224095`) |

---

### B. Kesepakatan Lululala (K01 — Mobility) ↔ JejakNusantara (K01 — Tourism)

| Aspek | Lululala → JejakNusantara | JejakNusantara → Lululala |
|---|---|---|
| **Base URL** | `https://ozanfikrilagi.stei.fun/api` | `https://lululala.stei.fun/api` |
| **Endpoint yang Dipakai** | `GET /health`, `GET /destinations`, `GET /destinations/{destination_id}`, `GET /cultural-stories/{story_id}` | `GET /health`, `GET /route-risk`, `POST /route-risk`, `GET /hazards`, `GET /summary` |
| **Autentikasi** | Publik (tanpa `X-API-Key`); `/health` dapat membalas `503` bila DB tidak tersedia | Header `X-API-Key` wajib untuk `/route-risk`, opsional untuk `/hazards` & `/summary` (`401` bila salah/kosong) |
| **Format Data & Koordinat** | JSON UTF-8; `GET /destinations` hanya mengembalikan ringkasan tanpa koordinat; `latitude`/`longitude`, `visit_information`, dan `stories` diambil dari `GET /destinations/{id}` | JSON UTF-8; `/route-risk` memakai `from`/`to` format `lat,lon`; `bbox` format `min_lon,min_lat,max_lon,max_lat`; `risk_level`: `Aman` \| `Waspada` \| `Hindari` |
| **Batas Pemanggilan & Resilience** | **Anti N+1:** detail destinasi diambil *lazy* saat dipilih dan di-cache **30 menit** (`list` di-cache 5 menit); timeout 7 dtk; fallback aman bila `503`/timeout | Maks **10 req/detik per IP** (`burst 20`, melebihi batas → HTTP `503`); disarankan timeout 6–10 dtk + cache lokal |
| **Tujuan Integrasi** | Menampilkan destinasi wisata & cerita budaya Bandung yang dilengkapi penilaian risiko perjalanan dan titik rawan sekitar destinasi | Memperkaya katalog wisata dengan informasi kondisi lalu lintas, genangan/banjir, dan risiko rute di Kota Bandung |
| **PIC / Kontak** | **JejakNusantara:** Ozan & Fikri | **Lululala:** Abdullah Ahmad Yusuf / Ayus (`18224073`), Sirojul Firdaus / Daus (`18224095`) |
