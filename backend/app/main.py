from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.modules.iam.router import router as iam_router, init_iam_db, get_current_user, get_me
from app.modules.monitoring.router import router as monitoring_router, init_monitoring_db, user_activity_counts
from app.modules.risk.router import router as risk_router, init_risk_db, count_user_commutes
from app.api_docs import API_DESCRIPTION, TAGS_METADATA, TAG_MITRA, GALAT_JWT, HealthOut, MeOut, galat, sukses


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_iam_db()
    init_monitoring_db()
    init_risk_db()
    yield


app = FastAPI(
    title="LintasSiaga Core Microservice API",
    version="1.0.0",
    description=API_DESCRIPTION,
    openapi_tags=TAGS_METADATA,
    contact={"name": "Kelompok Lululala (K01) - II3160 TST, STEI ITB"},
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get(
    "/api/health",
    tags=["Sistem", TAG_MITRA],
    summary="Cek layanan hidup",
    responses=sukses(HealthOut),
)
def health_check():
    """
    Mengembalikan `status: ok` bila microservice berjalan. Tidak butuh autentikasi dan tidak menyentuh data.

    Pakai untuk *health check* atau memastikan base URL benar sebelum memanggil endpoint lain.

    ```bash
    curl https://lululala.stei.fun/api/health
    ```
    """
    return {
        "status": "ok",
        "service": "lululala-core",
        "version": "1.0.0",
        "city": "Bandung",
        "bounded_contexts": ["iam", "monitoring", "risk"],
    }


@app.get(
    "/api/me",
    tags=["Identitas & Akses"],
    summary="Profil pengguna login + statistik aktivitas",
    responses={**sukses(MeOut), **galat({**GALAT_JWT, 404: "Pengguna tidak ditemukan"})},
)
def me_with_stats(user: dict = Depends(get_current_user)):
    """
    Sama dengan `GET /auth/me`, ditambah `stats` aktivitas pengguna: jumlah laporan, tanggapan
    (konfirmasi + bantahan), dan rute rutin. Dipakai layar Profil aplikasi.

    **Autentikasi:** `Authorization: Bearer <JWT>`.

    ```bash
    curl -H "Authorization: Bearer <JWT>" https://lululala.stei.fun/api/me
    ```
    """
    # Alias /api/auth/me ditambah stats dari context Pemantauan & Risiko (komposisi di root aplikasi).
    profile = get_me(user)
    return {**profile, "stats": {**user_activity_counts(user["user_id"]), "commutes": count_user_commutes(user["user_id"])}}


app.include_router(iam_router)
app.include_router(monitoring_router)
app.include_router(risk_router)
