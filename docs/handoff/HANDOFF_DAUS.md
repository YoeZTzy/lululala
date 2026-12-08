# Handoff Backend & Layanan Integrasi untuk Daus (Frontend / PWAM)

- **Dari:** Abdullah Ahmad Yusuf / Ayus (`18224073` — Backend, STB, Layanan Integrasi II3160 TST)
- **Untuk:** Sirojul Firdaus / Daus (`18224095` — Aplikasi Mobile Expo II3140 PWAM)
- **Branch:** `feat/backend-integration` (berangkat dari `main` commit `6f79dcb`)
- **Tenggat Pengumpulan Akhir:** **13 Desember 2026**

> **Jaminan Kompatibilitas:** Tidak ada satu pun file di dalam `mobile/` yang diubah, dan tidak ada *breaking change* pada seluruh endpoint `backend/` yang sudah dipakai oleh `mobile/src/services/ApiService.js`.

---

## 1. Ringkasan Perubahan Sejak Commit `main` Terakhir (`6f79dcb`)

| File | Jenis | Ringkasan & Alasan |
|---|---|---|
| `backend/app/api_docs.py` | Diubah | Menyeragamkan sisa nama `LintasSiaga` → `Lululala`, merapikan format Markdown `**Titik rawan (hazard)**`, memastikan dokumentasi rate limit (`10 req/s`, `burst 20`, status `503`) sinkron dengan `nginx.conf`. |
| `backend/app/modules/monitoring/router.py` | Diubah | Menyeragamkan pesan error `404` pada `/cities/{kota}/summary` dari `LintasSiaga (Lululala)` → `Lululala`. |
| `backend/.env.example` | Diubah | Melengkapi dokumentasi komentar untuk `PARTNER_API_KEYS` (satu key unik per kelompok mitra) dan `INTERNAL_INGEST_KEY`. |
| `README.md` | Diubah | Menyeragamkan judul & deskripsi menjadi `Lululala` serta menambahkan struktur folder `integration/`. |
| `.gitignore` | Diubah | Menambahkan `integration/.env` secara eksplisit agar rahasia API key tidak pernah ikut ter-commit. |
| `integration/` (folder baru) | Ditambah | Layanan integrasi FastAPI (ACL + Orchestrator) terpisah dari STB Armbian yang menggabungkan Core Lululala + SetaraSehat (Health) + JejakNusantara (Tourism) + Open-Meteo, lengkap dengan cache TTL, timeout, fallback aman, unit test, dan `integration/README.txt`. |
| `docs/handoff/HANDOFF_DAUS.md` & `PANDUAN_MITRA.md` | Ditambah | Dokumen handoff Frontend (file ini) & panduan integrasi + kesepakatan tertulis untuk kelompok mitra. |

**Status Uji Otomatis:**
- `backend/`: **11/11 suite lolos 100%** (`python -m tests.test_api`).
- `integration/`: **6/6 suite lolos 100%** (`python -m tests.test_integration`, termasuk simulasi SetaraSehat 401/403/timeout, JejakNusantara 503, anti N+1, cache, dan sync cuaca).

---

## 2. Kontrak API Layanan Integrasi (`integration/`)

Layanan integrasi berjalan **terpisah dari STB Armbian** (di laptop/VM/server terpisah).

### 2.1 Cara Menjalankan Lokal
```powershell
cd integration
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
# Minta nilai LULULALA_API_KEY, LULULALA_INTERNAL_KEY, dan SETARASEHAT_API_KEY ke Ayus (via chat privat)
.\.venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8001 --reload
```

- **Base URL lokal (browser/emulator):** `http://127.0.0.1:8001/integration`
- **Base URL untuk HP fisik (Expo Go di Wi-Fi sama):** `http://<IP_LAN_LAPTOP>:8001/integration`
- **Swagger UI:** `http://127.0.0.1:8001/integration/docs`
- **CORS:** sudah aktif (`*`) untuk Expo/web/Postman.

### 2.2 Daftar Endpoint

| Method & Path | Query / Path Params | Fungsi |
|---|---|---|
| `GET /integration/health` | — | Status layanan integrasi & konektivitas paralel ke 3 upstream (`lululala`, `setarasehat`, `jejaknusantara`). |
| `GET /integration/faskes` | `lat`, `lon`, `bbox`, `type`, `district`, `include_risk` (`bool`), `risk_limit` (`1..5`) | Daftar faskes SetaraSehat. **Selaras langsung dengan `getFaskes({ lat, lon })` di `ApiService.js`** (`id`, `nama`, `jenis`, `lat`, `lon` + kesiapan, `distance_km`, & opsional `route_risk`). |
| `GET /integration/faskes/{facility_id}` | `from_lat`, `from_lon`, `topic` | Detail 1 faskes + kesiapan real-time (`X-API-Key` SetaraSehat) + risiko rute Lululala + maks 3 artikel medis. |
| `GET /integration/destinasi` | `q`, `region`, `category`, `lat`, `lon` | Daftar destinasi JejakNusantara. **Selaras langsung dengan `getDestinasi({ lat, lon })` di `ApiService.js`**. **Anti N+1:** `lat`/`lon` bernilai `null` sampai detail destinasi dibuka (lalu ter-cache otomatis). |
| `GET /integration/destinasi/{destination_id}` | `from_lat`, `from_lon`, `include_story` (`bool`) | *Lazy load* koordinat & info kunjungan JejakNusantara (cache 30 menit) + risiko rute Lululala + titik rawan sekitar + opsional 1 cerita budaya. |
| `GET /integration/cerita/{story_id}` | — | Narasi lengkap cerita budaya JejakNusantara (di-cache 30 menit). |
| `GET /integration/ringkasan-kota` | — | Ringkasan gabungan lintas 3 domain (mobilitas Bandung + faskes + wisata) dengan status independen per sumber. |
| `POST /integration/sync/weather` | — | Ambil curah hujan Bandung terkini dari Open-Meteo → kirim ke Core Lululala `/api/internal/weather`. |

### 2.3 Contoh JSON Response (Kondisi Normal vs Fallback)

#### A. `GET /integration/faskes?lat=-6.8915&lon=107.6107&include_risk=true&risk_limit=1`

**Kondisi Normal (`source_status: "live"`):**
```json
{
  "source_status": "live",
  "source": "setarasehat",
  "cached_at": "2026-12-08T07:30:00.000000+00:00",
  "message": "Data fasilitas kesehatan berhasil diambil langsung dari SetaraSehat.",
  "total": 2,
  "items": [
    {
      "id": "faskes-coblong-01",
      "nama": "Puskesmas Coblong",
      "jenis": "puskesmas",
      "lat": -6.889,
      "lon": 107.612,
      "district": "Coblong",
      "area_category": "urban",
      "services": ["Poli Umum", "IGD"],
      "operating_hours": "08:00-20:00",
      "readiness_score": 84.0,
      "readiness_status": "Siap Melayani",
      "distance_km": 0.31,
      "route_risk": {
        "source_status": "live",
        "risk_level": "Waspada",
        "risk_score": 1.38,
        "weather_factor": 0.3,
        "matching_mode": "corridor_fallback",
        "causes_count": 1,
        "causes": [{ "id": 10, "incident_type": "genangan", "severity": 3 }],
        "message": "Risiko rute dinilai langsung dari Lululala (Waspada)."
      }
    }
  ]
}
```

**Kondisi Mitra Mati / Timeout (`source_status: "fallback"` — tetap HTTP `200 OK`, tidak crash `500`):**
```json
{
  "source_status": "fallback",
  "source": "setarasehat",
  "cached_at": null,
  "message": "Layanan SetaraSehat tidak dapat dihubungi ([setarasehat] Permintaan ke setarasehat melebihi batas waktu (7 detik).); menampilkan data cadangan sementara.",
  "total": 2,
  "items": [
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
      "readiness_score": null,
      "readiness_status": "Data sementara (mitra offline)",
      "distance_km": 9.95,
      "route_risk": null
    }
  ]
}
```
*(Bila sebelumnya pernah berhasil di-cache lalu mitra mati, `source_status` menjadi `"cached"` dan `items` menyajikan data asli terakhir dari cache.)*

#### B. `GET /integration/destinasi/{destination_id}?from_lat=-6.9158&from_lon=107.6611&include_story=true`

**Kondisi Normal (`source_status: "live"`):**
```json
{
  "source_status": "live",
  "cached_at": "2026-12-08T07:35:00.000000+00:00",
  "message": "Detail destinasi, koordinat, dan konteks risiko jalan berhasil dimuat.",
  "destinasi": {
    "id": "dest-gedung-sate",
    "nama": "Gedung Sate",
    "kategori": "sejarah",
    "region": "Bandung",
    "description": "Bangunan ikonik bersejarah di Kota Bandung.",
    "lat": -6.9025,
    "lon": 107.6187,
    "coordinates_loaded": true,
    "distance_km": 4.91,
    "visit_information": "Buka Selasa-Minggu 09:30-16:00 WIB.",
    "stories": [
      { "id": "story-01", "title": "Sejarah Ornamen Tusuk Sate", "category": "sejarah" }
    ]
  },
  "route_risk": {
    "source_status": "live",
    "risk_level": "Waspada",
    "risk_score": 1.38,
    "weather_factor": 0.3,
    "matching_mode": "corridor_fallback",
    "causes_count": 1,
    "causes": [{ "id": 10, "incident_type": "genangan", "severity": 3 }],
    "message": "Risiko rute dinilai langsung dari Lululala (Waspada)."
  },
  "nearby_hazards": {
    "source_status": "live",
    "total": 1,
    "hazards": [{ "id": 10, "incident_type": "genangan", "severity": 3, "status": "Aktif" }],
    "message": "Ditemukan 1 titik rawan di sekitar tujuan."
  },
  "featured_story": {
    "id": "story-01",
    "title": "Sejarah Ornamen Tusuk Sate",
    "category": "sejarah",
    "narrative": "Enam ornamen melambangkan biaya pembangunan 6 juta gulden.",
    "source": "Arsip Kota Bandung"
  }
}
```

**Kondisi JejakNusantara `503` (DB mati) tanpa cache (`source_status: "fallback"` — tetap HTTP `200 OK`):**
```json
{
  "source_status": "fallback",
  "cached_at": null,
  "message": "Detail destinasi belum dapat dimuat karena JejakNusantara bermasalah ([jejaknusantara] jejaknusantara merespons HTTP 503: Database tidak tersedia).",
  "destinasi": null,
  "route_risk": null,
  "nearby_hazards": null,
  "featured_story": null
}
```

### 2.4 Cara Menyambungkan ke `mobile/src/services/ApiService.js`
Karena path `/integration/faskes` dan `/integration/destinasi` sudah diselaraskan dengan fungsi eksisting Daus:
1. Tambahkan di `mobile/.env.local` (jangan di-commit):
   ```env
   EXPO_PUBLIC_API_URL=https://lululala.stei.fun/api
   EXPO_PUBLIC_HEALTH_API_URL=http://<HOST_INTEGRASI>:8001/integration
   EXPO_PUBLIC_TOURISM_API_URL=http://<HOST_INTEGRASI>:8001/integration
   ```
   *(Atau cukup buat satu variabel `EXPO_PUBLIC_INTEGRATION_URL=http://<HOST_INTEGRASI>:8001/integration` di `ApiService.js` agar lebih rapi.)*
2. `getFaskes({ lat, lon })` dan `getDestinasi({ lat, lon })` langsung cocok memanggil `/faskes` dan `/destinasi` tanpa perlu mengirim API key mitra dari aplikasi mobile (key mitra aman disimpan di server `integration/`).
3. Tambahkan 2 helper baru di `ApiService.js` untuk detail & ringkasan:
   - `getFaskesDetail(id, { fromLat, fromLon, topic })` → `GET /integration/faskes/${id}?from_lat=...&from_lon=...`
   - `getDestinasiDetail(id, { fromLat, fromLon, includeStory = true })` → `GET /integration/destinasi/${id}?from_lat=...&from_lon=...&include_story=true`
   - `getRingkasanKota()` → `GET /integration/ringkasan-kota`
4. Di komponen UI, tampilkan indikator/banner kecil apabila `response.source_status !== "live"` memakai `response.message` agar pengguna tahu data sedang dalam mode cache/cadangan.

---

## 3. To-Do List Konkret & Berurutan untuk Daus (Target Selesai: 13 Desember 2026)

1. **Integrasi `ApiService.js` & Layar UI Faskes/Destinasi (Estimasi: Hari 1–2)**
   - [ ] Arahkan `getFaskes` dan `getDestinasi` di `mobile/src/services/ApiService.js` ke layanan `integration/` (ganti data mock statis).
   - [ ] Tambahkan pemanggilan `getFaskesDetail`, `getDestinasiDetail`, dan opsional `getRingkasanKota`.
   - [ ] Tampilkan informasi kesiapan faskes (`readiness_score`, `readiness_status`), risiko rute Lululala (`route_risk.risk_level`), info kunjungan & cerita destinasi, serta banner status bila `source_status` adalah `"cached"` atau `"fallback"`.
   - [ ] Tangani kasus `destinasi.lat == null` pada list destinasi (ambil koordinat baru saat pengguna menekan kartu destinasi → memanggil `/integration/destinasi/{id}`).

2. **Selesaikan 5 Skenario Pengujian Fungsional yang Masih *Belum diuji* di Tabel 4.2 Tugas 2 (Estimasi: Hari 2–3)**
   - [ ] Buka kembali Tabel 4.2 Dokumentasi Tugas 2 dan identifikasi kelima skenario yang masih berstatus *Belum diuji*.
   - [ ] Jalankan ulang seluruh 5 skenario pada perangkat Android/Expo Go terhubung ke server live `https://lululala.stei.fun/api` dan catat bukti tangkapan layar (*screenshot*) + hasil Pass/Fail.

3. **Tambahkan Unit Test Jest & Uji Integrasi Saat Mitra Mati (Estimasi: Hari 3–4)**
   - [ ] Pasang & konfigurasi `jest` + `@testing-library/react-native` (atau `jest-expo`) di `mobile/`.
   - [ ] Tulis unit test untuk utilitas inti (`mobile/src/utils/*`) dan `ApiService.js` (mock `fetch` untuk kasus `200 live`, `cached`, `fallback`, `401` logout otomatis, `422` pemetaan galat, dan timeout).
   - [ ] Lakukan pengujian integrasi end-to-end dengan mematikan salah satu mitra (atau mengosongkan `SETARASEHAT_API_KEY` / memutus jaringan) dan verifikasi aplikasi tetap tampil normal tanpa crash.

4. **Susun Laporan Testing (`.pdf`), Build `Aplikasi_Release.apk`, & Demo Video Bersama (Estimasi: Hari 4–5, sebelum 13 Desember 2026)**
   - [ ] Gabungkan hasil test otomatis `backend` (11 suite), `integration` (6 suite), `mobile` (Jest), dan seluruh skenario fungsional (termasuk 5 skenario yang baru dilengkapi) ke dalam **Laporan Testing (`.pdf`)** *(catatan: jangan commit file `.pdf` ke repo Git, sudah di-ignore di `.gitignore`)*.
   - [ ] Pastikan URL produksi di build memakai HTTPS live (`https://lululala.stei.fun/api` dan URL layanan integrasi yang disepakati) lalu build **`Aplikasi_Release.apk`** via **EAS Build** (`eas build -p android --profile preview` / `production`).
   - [ ] Uji instalasi langsung `Aplikasi_Release.apk` di perangkat Android fisik (login akun demo `demo@lululala.id` / `Demo1234!`, peta hazard, lapor/konfirmasi, rute rutin, serta fitur integrasi faskes & destinasi).
   - [ ] Siapkan skrip & rekaman demo bersama Ayus: alur aplikasi mobile + integrasi lintas 2 kelompok mitra (SetaraSehat & JejakNusantara) + demo *graceful fallback* saat mitra offline + sync cuaca Open-Meteo.
