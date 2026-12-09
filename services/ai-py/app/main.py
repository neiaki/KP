import logging
import os

from fastapi import FastAPI

from app.models import DeskripsiRequest, DeskripsiResponse
from app.provider import TemplateProvider, get_provider, teks_template

logger = logging.getLogger("atcell-ai-py")

app = FastAPI(title="At Cell AI service (pilot)", version=os.getenv("SERVICE_VERSION", "dev"))

@app.get("/health")
def health() -> dict:
    nama_provider = os.getenv("AI_PROVIDER", "template").strip().lower() or "template"
    return {"status": "ok", "service": "atcell-ai-py", "provider": nama_provider}


@app.post("/deskripsi-produk", response_model=DeskripsiResponse)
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
