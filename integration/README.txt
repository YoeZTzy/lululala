================================================================================
LAYANAN INTEGRASI LINTASSIAGA — TUGAS 3 (II3160 TST)
Aplikasi LintasSiaga · Kelompok Lululala (K01) — Smart City & Mobility (Kota Bandung)
Anggota:
  - 18224073 — Abdullah Ahmad Yusuf (Backend, STB, Layanan Integrasi)
  - 18224095 — Sirojul Firdaus (Frontend / Aplikasi Mobile Expo)
================================================================================

1. ARSITEKTUR LAYANAN GABUNGAN
--------------------------------------------------------------------------------
Sesuai batasan sumber daya STB Armbian (RAM 2 GB), Core Microservice LintasSiaga
(folder `backend/`) hanya menjalankan domain inti (IAM, Monitoring, Risk) di STB.

Layanan Integrasi di folder `integration/` ini berjalan TERPISAH di luar STB
(misalnya di laptop/VM/server terpisah pada port 8001) dengan pola:
  - Anti-Corruption Layer (ACL): menerjemahkan skema JSON tiap mitra ke model
    internal LintasSiaga yang seragam dan mudah dikonsumsi aplikasi mobile.
  - Orchestrator: menggabungkan data lintas layanan dalam satu panggilan API.

Diagram Alur:
  [Aplikasi Mobile Expo LintasSiaga / Klien]
              |
              v
  [Layanan Integrasi — FastAPI :8001]  (di luar STB)
     |          |               |                |
     v          v               v                v
  Core       Mitra 1         Mitra 2          API Publik
  LintasSiaga SetaraSehat    JejakNusantara   Open-Meteo
  (STB K01)  (Health K01)    (Tourism K01)    (Cuaca Bandung)

Sumber API yang Diintegrasikan:
  1. Core LintasSiaga (K01)    : https://lululala.stei.fun/api
     - GET  /health, /summary, /hazards
     - GET  /route-risk (X-API-Key)
     - POST /internal/weather (X-Internal-Key)
  2. Mitra 1 — SetaraSehat     : https://jinpachi.stei.fun/api
     - GET  /health, /facilities, /articles (Publik)
     - GET  /auth/partner-check, /facilities/{facility_id}/readiness (X-API-Key)
  3. Mitra 2 — JejakNusantara  : https://ozanfikrilagi.stei.fun/api
     - GET  /health, /destinations, /destinations/{id}, /cultural-stories/{id} (Publik)
  4. API Publik Open-Meteo     : https://api.open-meteo.com/v1/forecast
     - Curah hujan terkini Kota Bandung -> diteruskan ke Core LintasSiaga.


2. KONFIGURASI (.env)
--------------------------------------------------------------------------------
Salin `.env.example` menjadi `.env` di dalam folder `integration/` (JANGAN commit `.env`):

  INTEGRATION_HOST=0.0.0.0
  INTEGRATION_PORT=8001

  LULULALA_BASE_URL=https://lululala.stei.fun/api
  LULULALA_API_KEY=<isi-key-aktif-dari-PARTNER_API_KEYS-STB>
  LULULALA_INTERNAL_KEY=<isi-sama-dengan-INTERNAL_INGEST_KEY-STB>

  SETARASEHAT_BASE_URL=https://jinpachi.stei.fun/api
  SETARASEHAT_API_KEY=<isi-X-API-Key-dari-kelompok-SetaraSehat>

  JEJAKNUSANTARA_BASE_URL=https://ozanfikrilagi.stei.fun/api

  OPEN_METEO_URL=https://api.open-meteo.com/v1/forecast
  BANDUNG_LAT=-6.9175
  BANDUNG_LON=107.6191

  HTTP_TIMEOUT_SECONDS=12.0
  CACHE_TTL_SECONDS=300
  DETAIL_CACHE_TTL_SECONDS=1800


3. CARA MENJALANKAN LOKAL
--------------------------------------------------------------------------------
A. Windows PowerShell:
  cd integration
  python -m venv .venv
  .\.venv\Scripts\python.exe -m pip install -r requirements.txt
  Copy-Item .env.example .env
  # Edit file .env dan isi API key yang sesuai
  .\.venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8001 --reload

B. Linux / macOS:
  cd integration
  python3 -m venv .venv
  source .venv/bin/activate
  pip install -r requirements.txt
  cp .env.example .env
  # Edit file .env dan isi API key yang sesuai
  uvicorn app.main:app --host 0.0.0.0 --port 8001 --reload

C. Publikasi HTTPS via Cloudflare Tunnel (di luar STB):
  Untuk akses publik dari aplikasi mobile release (HTTPS wajib di Android),
  hubungkan port lokal 8001 ke hostname publik:
    https://lululala-int.stei.fun/integration
  menggunakan Cloudflare Tunnel (`k01-lululala-int` -> `http://localhost:8001`):
    cloudflared tunnel run --token <CLOUDFLARE_TUNNEL_TOKEN>

Dokumentasi interaktif (Swagger UI) tersedia di:
  - Lokal  : http://127.0.0.1:8001/integration/docs
  - Publik : https://lululala-int.stei.fun/integration/docs


4. DAFTAR ENDPOINT
--------------------------------------------------------------------------------
  GET  /integration/health
       Cek status layanan integrasi & konektivitas paralel ke 3 upstream
       (LintasSiaga, SetaraSehat + partner-check, JejakNusantara).

  GET  /integration/faskes
       Daftar faskes dari SetaraSehat dengan skema seragam (selaras getFaskes()).
       Query opsional:
         lat, lon       : koordinat pengguna (hitung distance_km & urut terdekat)
         bbox           : min_lon,min_lat,max_lon,max_lat
         type           : puskesmas | klinik | rsud | apotek
         district       : nama kecamatan (mis. Pangalengan)
         include_risk   : true/false (nilai risiko rute LintasSiaga ke faskes terdekat)
         risk_limit     : 1..5 (default 3)

  GET  /integration/faskes/{facility_id}
       Detail faskes + kesiapan real-time (/readiness via X-API-Key) + opsi
       risiko rute LintasSiaga (from_lat, from_lon) + artikel medis SetaraSehat (topic).

  GET  /integration/destinasi
       Daftar destinasi wisata JejakNusantara (selaras getDestinasi()).
       ANTI N+1: hanya memanggil GET /api/destinations. Koordinat lat/lon diisi
       dari cache detail bila sudah pernah dibuka, atau null bila belum.
       Query opsional: q, region, category, lat, lon.

  GET  /integration/destinasi/{destination_id}
       Lazy-load detail & koordinat destinasi dari JejakNusantara (di-cache 30 mnt)
       + penilaian risiko rute LintasSiaga (jika from_lat & from_lon diisi)
       + titik rawan aktif di sekitar destinasi (/hazards)
       + opsional cerita budaya pertama (include_story=true).

  GET  /integration/cerita/{story_id}
       Detail narasi cerita budaya dari JejakNusantara (di-cache 30 menit).

  GET  /integration/ringkasan-kota
       Ringkasan gabungan lintas 3 domain (mobilitas Bandung + kesiapan faskes
       + katalog wisata) dengan status independen per sumber.

  POST /integration/sync/weather
       Sinkronisasi on-demand curah hujan Bandung dari Open-Meteo ke
       POST /api/internal/weather di Core LintasSiaga memakai X-Internal-Key.


5. CONTOH CURL
--------------------------------------------------------------------------------
# 1) Cek kesehatan seluruh upstream
curl http://127.0.0.1:8001/integration/health

# 2) Daftar faskes terdekat dari ITB Ganesha + risiko rute 2 faskes terdekat
curl "http://127.0.0.1:8001/integration/faskes?lat=-6.8915&lon=107.6107&include_risk=true&risk_limit=2"

# 3) Detail kesiapan 1 faskes + risiko rute dari Antapani + artikel kesehatan
curl "http://127.0.0.1:8001/integration/faskes/faskes-pangalengan-01?from_lat=-6.9158&from_lon=107.6611&topic=demam"

# 4) Daftar destinasi wisata (anti N+1)
curl "http://127.0.0.1:8001/integration/destinasi?region=Bandung"

# 5) Detail destinasi + risiko rute dari Antapani + hazard sekitar + cerita budaya
curl "http://127.0.0.1:8001/integration/destinasi/<DESTINATION_ID>?from_lat=-6.9158&from_lon=107.6611&include_story=true"

# 6) Ringkasan gabungan lintas 3 domain
curl http://127.0.0.1:8001/integration/ringkasan-kota

# 7) Sinkronisasi cuaca Open-Meteo -> Core LintasSiaga
curl -X POST http://127.0.0.1:8001/integration/sync/weather


6. MEKANISME RESILIENCE & FALLBACK
--------------------------------------------------------------------------------
  1. Timeout per Request Eksternal:
     Setiap panggilan HTTP keluar dibatasi `HTTP_TIMEOUT_SECONDS` (default 12 dtk,
     disesuaikan karena STB mitra kadang membutuhkan ~10 dtk) agar layanan tidak
     menggantung saat STB mitra lambat/offline.
  2. In-Memory TTL Cache + Stale Fallback:
     - Daftar faskes/destinasi di-cache 5 menit (`CACHE_TTL_SECONDS=300`).
     - Detail koordinat & cerita JejakNusantara di-cache 30 menit
       (`DETAIL_CACHE_TTL_SECONDS=1800`) untuk mencegah N+1 spam ke STB mitra.
     - Jika upstream gagal (timeout, koneksi putus, HTTP 503 DB mati), layanan
       otomatis menyajikan data cache terakhir (`source_status: "cached"`).
  3. Graceful Degradation (Tidak Pernah Crash 500 karena Mitra Mati):
     - Jika belum ada cache, layanan mengembalikan data cadangan aman disertai
       `source_status: "fallback"` dan `message` berbahasa Indonesia.
     - Jika `SETARASEHAT_API_KEY` belum diisi (401) atau ditolak (403) pada
       `/facilities/{id}/readiness`, detail faskes tetap mengembalikan 200 OK
       dengan kesiapan dasar dari `/facilities` dan status `fallback`.
  4. CORS Aktif:
     Middleware CORS terbuka (`allow_origins=["*"]`) agar mudah diuji dari
     aplikasi Expo Go, web, maupun Postman.


7. MENJALANKAN PENGUJIAN OTOMATIS
--------------------------------------------------------------------------------
Pengujian unit & integrasi (menggunakan mock transport untuk simulasi live,
cache, anti-N+1, SetaraSehat 401/403/timeout, JejakNusantara 503, dan sync cuaca):

  cd integration
  .\.venv\Scripts\python.exe -m tests.test_integration
