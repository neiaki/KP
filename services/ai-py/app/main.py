import hmac
import logging
import os

from fastapi import Depends, FastAPI, HTTPException, Request

from app.models import DeskripsiRequest, DeskripsiResponse
from app.provider import TemplateProvider, get_provider, teks_template

logger = logging.getLogger("atcell-ai-py")

_TOKEN_TERISI = bool(os.getenv("AI_SERVICE_TOKEN", ""))

if not _TOKEN_TERISI:
    logger.warning(
        "AI_SERVICE_TOKEN kosong: endpoint deskripsi terbuka. "
        "Hanya aman untuk pemakaian lokal pilot; isi token sebelum "
        "service terekspos ke pemanggil lain."
    )

app = FastAPI(
    title="At Cell AI service (pilot)",
    version=os.getenv("SERVICE_VERSION", "dev"),
    # Dokumentasi interaktif FastAPI mematikan dirinya bila token terisi:
    # /docs yang terbuka memetakan seluruh permukaan service untuk
    # pemanggil yang tidak berhak, dan tidak dibutuhkan healthcheck.
    docs_url=None if _TOKEN_TERISI else "/docs",
    redoc_url=None if _TOKEN_TERISI else "/redoc",
    openapi_url=None if _TOKEN_TERISI else "/openapi.json",
)


def wajibkan_token_service(request: Request) -> None:
    """Auth antar-service untuk endpoint deskripsi.

    Bila AI_SERVICE_TOKEN terisi, pemanggil wajib mengirim header
    X-AI-Service-Token yang sama persis (dibandingkan dengan
    hmac.compare_digest). Bila token kosong tetapi provider AI aktif,
    endpoint menolak dengan 503 (fail-closed): service yang memegang
    kunci provider tidak boleh terbuka hanya karena satu variabel
    lupa disetel. Token kosong hanya boleh bersama provider template
    pada pemakaian lokal pilot. /health sengaja tidak dilindungi
    karena healthcheck tidak membawa data sensitif.
    """
    expected = os.getenv("AI_SERVICE_TOKEN", "")
    provider = os.getenv("AI_PROVIDER", "template").strip().lower()
    if not expected:
        if provider in ("openai-compatible", "openai"):
            raise HTTPException(
                status_code=503,
                detail="AI_SERVICE_TOKEN wajib bila provider AI aktif",
            )
        return
    given = request.headers.get("x-ai-service-token", "")
    if not hmac.compare_digest(given, expected):
        raise HTTPException(status_code=401, detail="token service tidak valid")

@app.get("/health")
def health() -> dict:
    nama_provider = os.getenv("AI_PROVIDER", "template").strip().lower() or "template"
    return {"status": "ok", "service": "atcell-ai-py", "provider": nama_provider}


@app.post(
    "/deskripsi-produk",
    response_model=DeskripsiResponse,
    dependencies=[Depends(wajibkan_token_service)],
)
def deskripsi_produk(req: DeskripsiRequest) -> DeskripsiResponse:
    try:
        provider = get_provider()
        teks = provider.generate(req)
    except Exception as exc:
        # Kegagalan provider tidak boleh menjadi error mentah ke
        # pemanggil: teks template tetap diberikan dengan label jujur.
        # Yang dicatat hanya nama kelas exception, tidak isinya.
        logger.warning("provider deskripsi gagal (%s), memakai template", type(exc).__name__)
        return DeskripsiResponse(deskripsi=teks_template(req), sumber="template")

    if isinstance(provider, TemplateProvider):
        return DeskripsiResponse(deskripsi=teks, sumber="template")
    return DeskripsiResponse(
        deskripsi=teks,
        sumber="ai",
        model=os.getenv("AI_MODEL", "gpt-4o-mini"),
    )
