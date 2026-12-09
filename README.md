# LintasSiaga — Smart City & Mobility (Kelompok Lululala · K01)

Proyek Gabungan **II3160 Teknologi Sistem Terintegrasi (TST) × II3140 Pengembangan Aplikasi Web & Mobile (PWAM)**, STEI ITB.

- **Anggota:**
  - `18224073` — Abdullah Ahmad Yusuf (Role A — Backend, STB Armbian, Layanan Integrasi TST)
  - `18224095` — Sirojul Firdaus (Role B — Aplikasi Mobile Expo PWAM)
- **Kelompok / Set Integrasi:** `k01-Lululala` — **SET A** (bersama SetaraSehat & JejakNusantara)
- **URL Core Microservice Live (STB):** `https://lululala.stei.fun/api`
- **Dokumentasi OpenAPI Core:**
  - Swagger UI: `https://lululala.stei.fun/api/docs`
  - ReDoc: `https://lululala.stei.fun/api/redoc`
  - OpenAPI JSON: `https://lululala.stei.fun/api/openapi.json`
- **URL Layanan Integrasi (di luar STB):**
  - Publik (Cloudflare Tunnel): `https://lululala-int.stei.fun/integration` (Swagger: `https://lululala-int.stei.fun/integration/docs`)
  - Lokal: `http://127.0.0.1:8001/integration`
- **Akun Demo Aplikasi:** `demo@lululala.id` / `Demo1234!`

## Struktur Repositori

```text
lululala/
├── backend/                # FastAPI Modular Monolith (IAM, Monitoring, Risk) + Nginx Gateway + Docker (STB)
│   ├── app/
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── api_docs.py
│   │   ├── shared/event_bus.py
│   │   └── modules/
│   │       ├── iam/router.py
│   │       ├── monitoring/router.py
│   │       └── risk/router.py
│   ├── nginx/nginx.conf
│   ├── tests/test_api.py
│   ├── Dockerfile
│   ├── docker-compose.yml
│   ├── requirements.txt
│   └── .env.example
├── integration/            # Layanan Integrasi Tugas 3 (ACL + Orchestrator, berjalan di luar STB)
│   ├── app/
│   │   ├── clients/        # ACL client per sumber (LintasSiaga, SetaraSehat, JejakNusantara, Open-Meteo)
│   │   ├── services/       # Orchestrator gabungan + fallback/cache TTL
│   │   └── routers/        # Endpoint /integration/*
│   ├── tests/test_integration.py
│   ├── requirements.txt
│   ├── .env.example
│   └── README.txt          # Dokumentasi arsitektur, konfigurasi, curl, dan mekanisme fallback
└── mobile/                 # React Native (Expo SDK 58) App "Lululala", desain Hi-Fi Figma
    ├── App.js              # memuat font Plus Jakarta Sans
    ├── app.json
    ├── PLAN_HIFI.md        # rencana & keputusan desain Hi-Fi
    ├── scripts/cek-utils.mjs
    └── src/
        ├── theme/          # token warna Figma, tipografi, spacing, radius
        ├── components/     # komponen Figma: Input, Tombol, Chip, Badge, TabBar, KartuRute, Penanda, ...
        ├── assets/svg/     # aset SVG dari Figma (logo, tekstur header, penanda)
        ├── context/AuthContext.js   # sesi JWT di expo-secure-store, logout otomatis 401
        ├── navigation/AppNavigator.js
        ├── services/ApiService.js   # microservice + layanan integrasi mitra
        ├── hooks/useMuat.js
        ├── utils/          # jadwal, geo, cuaca, waktu, lokasi, validasi
        └── screens/        # Login, Daftar, Beranda, TambahRute, DetailRute, Peta,
                            # DetailTitikRawan, Lapor, LaporanTerkirimModal, Profil
```

---

## Kontrak API & Autentikasi (Core Microservice)

Core Microservice LintasSiaga (Kelompok Lululala) berjalan di STB Armbian (RAM 2 GB) di balik **Nginx Reverse Proxy** + **Cloudflare Tunnel** (`https://lululala.stei.fun/api`).

### Mekanisme Autentikasi
- **Publik:** `GET /api/health` (cek ketersediaan layanan).
- **Mitra (`X-API-Key`):** Setiap kelompok mitra mendapat satu kunci unik dari PIC Kelompok Lululala (`Abdullah Ahmad Yusuf / 18224073`). Kunci tidak dicantumkan di repositori publik.
- **Warga (`Authorization: Bearer <JWT>`):** Diperoleh dari `POST /api/auth/login` atau `POST /api/auth/register` untuk fitur aplikasi mobile (rute rutin & pelaporan titik rawan).
- **Internal (`X-Internal-Key`):** Khusus ingest cuaca/laporan resmi (`POST /api/internal/weather`, `POST /api/internal/official-reports`).

### Daftar Endpoint untuk Kelompok Mitra

| Method & Endpoint | Autentikasi | Ringkasan |
|---|---|---|
| `GET /api/health` | Publik | Status kesehatan layanan & metadata versi |
| `GET /api/route-risk?from=lat,lon&to=lat,lon` | Wajib `X-API-Key` | Evaluasi risiko rute (`risk_level`, `risk_score`, `weather_factor`, `matching_mode`, `causes`) |
| `POST /api/route-risk` | Wajib `X-API-Key` | Evaluasi risiko rute dengan body JSON `{ "from": "lat,lon", "to": "lat,lon" }` |
| `GET /api/hazards?bbox=min_lon,min_lat,max_lon,max_lat` | Publik / opsional `X-API-Key` | Daftar titik rawan aktif (banjir/genangan, kemacetan, dll.) di area `bbox` |
| `GET /api/summary` | Publik / opsional `X-API-Key` | Ringkasan kondisi mobilitas & cuaca Kota Bandung |
| `GET /api/cities/bandung/summary` | Publik / opsional `X-API-Key` | Alias ringkasan per kota (`bandung`) |

> **Konvensi Koordinat & Rate Limit:**
> - Parameter `from` dan `to` pada `/route-risk` memakai urutan **`lat,lon`** (contoh: `-6.9158,107.6611`).
> - Parameter `bbox` pada `/hazards` memakai urutan **`min_lon,min_lat,max_lon,max_lat`** (contoh: `107.55,-6.98,107.72,-6.85`).
> - Nginx gateway menerapkan rate limit **`10 req/s` (`burst=20 nodelay`)** per IP; permintaan yang melebihi batas akan menerima **HTTP `503`**.
> - Mengirim `X-API-Key` kosong pada `/route-risk` atau `X-API-Key` tidak valid pada endpoint mitra akan mengembalikan **HTTP `401`**.

### Contoh Pemanggilan (`curl`)

```bash
# 1. Cek kesehatan layanan (publik)
curl -i https://lululala.stei.fun/api/health

# 2. Cek risiko rute (wajib header X-API-Key)
curl -H "X-API-Key: <API_KEY_MITRA>" \
  "https://lululala.stei.fun/api/route-risk?from=-6.9158,107.6611&to=-6.8915,107.6107"

# 3. Daftar titik rawan di area Kota Bandung
curl -H "X-API-Key: <API_KEY_MITRA>" \
  "https://lululala.stei.fun/api/hazards?bbox=107.55,-6.98,107.72,-6.85"

# 4. Ringkasan mobilitas & cuaca Kota Bandung
curl https://lululala.stei.fun/api/summary
```

---

## Layanan Integrasi Tugas 3 (`integration/`)

Sesuai batasan arsitektur STB Armbian (RAM 2 GB), layanan integrasi dibangun **terpisah di luar STB** pada folder `integration/` menggunakan **FastAPI** dengan pola **Anti-Corruption Layer (ACL) + Orchestrator**. Layanan ini menggabungkan Core LintasSiaga dengan dua kelompok mitra SET A (**SetaraSehat** & **JejakNusantara**) serta API publik **Open-Meteo**.

Detail lengkap arsitektur, daftar endpoint, contoh `curl`, dan skema *fallback* tersedia di [`integration/README.txt`](integration/README.txt).

### Ringkasan Endpoint Integrasi

| Method & Endpoint | Fungsi |
|---|---|
| `GET /integration/health` | Cek konektivitas paralel ke Core LintasSiaga, SetaraSehat (`+ partner-check`), dan JejakNusantara |
| `GET /integration/faskes` | Daftar faskes SetaraSehat (urut jarak dari `lat,lon`, opsional risiko rute LintasSiaga `include_risk=true`) |
| `GET /integration/faskes/{facility_id}` | Detail kesiapan faskes (`/readiness` via `X-API-Key`), risiko rute LintasSiaga, dan artikel medis |
| `GET /integration/destinasi` | Daftar destinasi JejakNusantara (**anti N+1**, hanya 1 panggilan list) |
| `GET /integration/destinasi/{destination_id}` | Lazy-load detail & koordinat destinasi (cache 30 mnt) + risiko rute + hazard sekitar + cerita budaya |
| `GET /integration/cerita/{story_id}` | Narasi cerita budaya JejakNusantara (cache 30 mnt) |
| `GET /integration/ringkasan-kota` | Ringkasan gabungan lintas 3 domain (mobilitas, kesehatan, wisata) |
| `POST /integration/sync/weather` | Sinkronisasi on-demand curah hujan Bandung dari Open-Meteo ke Core LintasSiaga (`X-Internal-Key`) |

### Mekanisme Resilience
- **Timeout per request eksternal:** `HTTP_TIMEOUT_SECONDS=12.0` detik (diakomodasi untuk latensi STB mitra ~10 detik).
- **In-memory TTL Cache + Stale Fallback:** cache list 5 menit (`300s`) dan detail/koordinat JejakNusantara 30 menit (`1800s`, mencegah *N+1 request*).
- **Graceful Degradation:** bila STB mitra *offline*, timeout, `503`, atau `401`/`403`, layanan **tidak crash (`500`)** melainkan mengembalikan data cache (`source_status: "cached"`) atau cadangan aman (`source_status: "fallback"`) dengan pesan berbahasa Indonesia.

### Menjalankan Layanan Integrasi (Windows PowerShell)

```powershell
cd integration
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
# Edit integration/.env untuk mengisi LULULALA_API_KEY, LULULALA_INTERNAL_KEY, dan SETARASEHAT_API_KEY
.\.venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8001 --reload
```

Untuk publikasi HTTPS via Cloudflare Tunnel (`https://lululala-int.stei.fun/integration` -> `http://localhost:8001`), jalankan di terminal terpisah:

```powershell
cloudflared tunnel run --token <CLOUDFLARE_TUNNEL_TOKEN>
```

---

## Kesepakatan Tertulis Integrasi (SET A — Tugas 3 TST)

Integrasi lintas kelompok **SET A (Kelas K01)** dilakukan secara dua arah dengan dua kelompok mitra: **SetaraSehat** (tema *Health*) dan **JejakNusantara** (tema *Tourism*).

### 1. LintasSiaga (Kelompok `k01-Lululala`) ↔ SetaraSehat (`k01-jinpachi`, Tema Health)

| Aspek | LintasSiaga (`lululala`) mengonsumsi SetaraSehat | SetaraSehat mengonsumsi LintasSiaga (`lululala`) |
|---|---|---|
| **Base URL** | `https://jinpachi.stei.fun/api` | `https://lululala.stei.fun/api` |
| **Endpoint yang Dipakai** | `GET /api/health`, `GET /api/auth/partner-check`, `GET /api/facilities`, `GET /api/facilities/{facility_id}/readiness`, `GET /api/articles` | `GET /api/health`, `GET /api/route-risk?from=lat,lon&to=lat,lon`, `POST /api/route-risk`, `GET /api/hazards?bbox=...`, `GET /api/summary` |
| **Autentikasi** | Publik (`/health`, `/facilities`, `/articles`); wajib header `X-API-Key` khusus Kelompok Lululala untuk `/auth/partner-check` & `/facilities/{id}/readiness` | Publik (`/health`, `/summary`, `/hazards`); wajib header `X-API-Key` khusus SetaraSehat untuk `/route-risk` |
| **Format Data & Koordinat** | JSON; `bbox=min_lon,min_lat,max_lon,max_lat`; respons faskes memuat `latitude`, `longitude`, `readiness_score`, `readiness_status` | JSON; `from`/`to` memakai `lat,lon`; `bbox` memakai `min_lon,min_lat,max_lon,max_lat` |
| **Batas Pemanggilan & Resilience** | Timeout 12 detik, in-memory cache 5 menit (`CACHE_TTL_SECONDS=300`), fallback ke data dasar `/facilities` atau cache bila `/readiness` gagal/timeout | Nginx rate limit `10 req/s` (`burst=20 nodelay`, HTTP `503` jika melebihi batas) |
| **Tujuan Integrasi** | Menampilkan faskes terdekat, status kesiapan real-time, artikel medis relevan, serta evaluasi risiko rute menuju faskes di aplikasi LintasSiaga | Memberikan informasi risiko rute dan titik rawan mobilitas menuju fasilitas kesehatan bagi pengguna SetaraSehat |
| **PIC / Kontak** | Abhinaya Rajendra Fargaz & Muchammad Rafif Azis Syahlevi (`k01-jinpachi`) | Abdullah Ahmad Yusuf (`18224073`) & Sirojul Firdaus (`18224095`) (`k01-Lululala`) |

### 2. LintasSiaga (Kelompok `k01-Lululala`) ↔ JejakNusantara (`k01-OzanFikriLagi`, Tema Tourism)

| Aspek | LintasSiaga (`lululala`) mengonsumsi JejakNusantara | JejakNusantara mengonsumsi LintasSiaga (`lululala`) |
|---|---|---|
| **Base URL** | `https://ozanfikrilagi.stei.fun/api` | `https://lululala.stei.fun/api` |
| **Endpoint yang Dipakai** | `GET /api/health`, `GET /api/destinations`, `GET /api/destinations/{destination_id}`, `GET /api/cultural-stories/{story_id}` | `GET /api/health`, `GET /api/route-risk?from=lat,lon&to=lat,lon`, `POST /api/route-risk`, `GET /api/hazards?bbox=...`, `GET /api/summary` |
| **Autentikasi** | Publik (tanpa `X-API-Key`) | Publik (`/health`, `/summary`, `/hazards`); wajib header `X-API-Key` khusus JejakNusantara untuk `/route-risk` |
| **Format Data & Koordinat** | JSON; `/destinations` tidak memuat koordinat, sehingga `latitude` & `longitude` diambil secara *lazy* dari `/destinations/{id}` | JSON; `from`/`to` memakai `lat,lon`; `bbox` memakai `min_lon,min_lat,max_lon,max_lat` |
| **Batas Pemanggilan & Resilience** | **Anti N+1:** `/integration/destinasi` hanya memanggil 1 request list; detail & cerita di-cache 30 menit (`DETAIL_CACHE_TTL_SECONDS=1800`); timeout 12 detik; fallback aman saat `/health` membalas `503` | Nginx rate limit `10 req/s` (`burst=20 nodelay`, HTTP `503` jika melebihi batas) |
| **Tujuan Integrasi** | Menampilkan katalog destinasi wisata Bandung & cerita budaya beserta risiko rute dan titik rawan aktif di sekitar destinasi | Memberikan informasi risiko perjalanan & titik rawan menuju destinasi wisata bagi pengguna JejakNusantara |
| **PIC / Kontak** | Fikrifalah Muslich & Haidarrozan Pramasony (`k01-OzanFikriLagi`) | Abdullah Ahmad Yusuf (`18224073`) & Sirojul Firdaus (`18224095`) (`k01-Lululala`) |

---

## Menjalankan Backend

### 1. Dengan Docker (STB Armbian / Server)
```bash
cd backend
cp .env.example .env
# Edit .env dengan JWT_SECRET, PARTNER_API_KEYS, dan INTERNAL_INGEST_KEY
docker compose up -d --build
curl -i http://127.0.0.1:8080/api/health
```

### 2. Pengujian Otomatis Lokal (Windows PowerShell)
```powershell
# Backend Core Microservice (11/11 test suite)
cd backend
.\.venv\Scripts\python.exe -m tests.test_api

# Layanan Integrasi Tugas 3 (6/6 test suite — termasuk simulasi mitra offline/401/403/503)
cd ..\integration
.\.venv\Scripts\python.exe -m tests.test_integration
```

---

## Menjalankan Aplikasi Mobile (Expo Go)
```powershell
cd mobile
npm install
npx expo start
```
Scan QR Code memakai aplikasi **Expo Go** di HP. Secara default, aplikasi terhubung ke `https://lululala.stei.fun/api` (dapat dioverride lewat environment variable `EXPO_PUBLIC_API_URL`).

Variabel lingkungan opsional (buat `mobile/.env.local`, jangan di-commit):

| Variabel | Fungsi |
|---|---|
| `EXPO_PUBLIC_API_URL` | Base URL microservice, mis. `http://192.168.1.10:8080/api` untuk backend lokal |
| `EXPO_PUBLIC_INTEGRATION_URL` | Base URL layanan integrasi Lululala, berakhiran `/integration`. Default `https://lululala-int.stei.fun/integration`; untuk lokal mis. `http://192.168.1.10:8001/integration`. Dipakai untuk data faskes (SetaraSehat) dan wisata (JejakNusantara). Key mitra tetap di server integrasi, tidak pernah di aplikasi. |

Cek util tanpa perangkat: `node mobile/scripts/cek-utils.mjs`.

Ikon dan splash dibuat dari `mobile/src/assets/svg/logo-tanda.svg`: `cd mobile && node scripts/buat-ikon.mjs` (renderer diambil lewat `npx`, tidak masuk `package.json`).

APK (EAS, profil di `mobile/eas.json`): `cd mobile && npx eas-cli build -p android --profile production`.
