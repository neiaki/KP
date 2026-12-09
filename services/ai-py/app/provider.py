import os
from typing import Protocol

import httpx

from app.models import DeskripsiRequest


class ProviderError(RuntimeError):
    pass


class DeskripsiProvider(Protocol):
    nama: str

    def generate(self, req: DeskripsiRequest) -> str:
        ...


def teks_template(req: DeskripsiRequest) -> str:
    """Draf deterministik tanpa AI, dipakai sebagai fallback jujur.

    Template ini penting karena dua alasan: service tetap berguna tanpa
    API key apa pun, dan kegagalan provider tidak pernah berwujud teks
    kosong atau error mentah ke pemanggil.
    """
    specs = req.specs.strip()
    spek = f" Spesifikasi tercatat: {specs}." if specs else ""
    if req.kondisi == "second":
        return (
            f"{req.brand} {req.model_name} kondisi second dari At Cell, "
            f"sudah diperiksa satu per satu sebelum dijual.{spek}"
        )
    return (
        f"{req.brand} {req.model_name} baru garansi resmi, siap dipakai "
        f"dengan kondisi prima dari At Cell.{spek}"
    )


class TemplateProvider:
    nama = "template"

    def generate(self, req: DeskripsiRequest) -> str:
        return teks_template(req)


class OpenAICompatibleProvider:
    """Provider untuk endpoint chat/completions yang kompatibel OpenAI.

    Basis URL, nama model, dan API key semuanya dari environment.
    Endpoint yang sama melayani API provider langsung maupun gateway
    pihak ketiga, jadi service ini tidak terikat satu vendor.
    """

    nama = "openai-compatible"

    def __init__(self, base_url: str, api_key: str, model: str, timeout: float = 20.0):
        if not api_key:
            raise ProviderError("AI_API_KEY belum terisi")
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.model = model
        self.timeout = timeout

    def generate(self, req: DeskripsiRequest) -> str:
        prompt = (
            "Tulis deskripsi produk Bahasa Indonesia yang jujur dan ringkas "
            "(2-3 kalimat) untuk handphone berikut. Jangan mengarang fitur "
            f"yang tidak tercatat.\nMerek: {req.brand}\nModel: {req.model_name}\n"
            f"Kondisi: {req.kondisi}\nSpesifikasi tercatat: {req.specs or '(tidak ada)'}"
        )
        try:
            with httpx.Client(timeout=self.timeout) as client:
                response = client.post(
                    f"{self.base_url}/chat/completions",
                    headers={
                        "Authorization": f"Bearer {self.api_key}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": self.model,
                        "messages": [
                            {"role": "system", "content": "Kamu menulis copy katalog toko HP."},
                            {"role": "user", "content": prompt},
                        ],
                        "temperature": 0.4,
                    },
                )
                response.raise_for_status()
                data = response.json()
        except httpx.HTTPError as exc:
            # Nama kelas exception saja yang boleh naik: pesan httpx bisa
            # memuat URL, dan URL di sini tidak pernah boleh membawa kunci.
            raise ProviderError(type(exc).__name__) from exc
        try:
            teks = data["choices"][0]["message"]["content"].strip()
        except (KeyError, IndexError, TypeError, AttributeError) as exc:
            raise ProviderError("respons provider tidak berbentuk") from exc
        if not teks:
            raise ProviderError("respons provider kosong")
        return teks


def get_provider() -> DeskripsiProvider:
    nama = os.getenv("AI_PROVIDER", "template").strip().lower()
    if nama in ("openai-compatible", "openai"):
        return OpenAICompatibleProvider(
            base_url=os.getenv("AI_BASE_URL", "https://api.openai.com/v1"),
            api_key=os.getenv("AI_API_KEY", ""),
            model=os.getenv("AI_MODEL", "gpt-4o-mini"),
        )
    return TemplateProvider()
