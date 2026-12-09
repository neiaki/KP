from typing import Literal, Optional

from pydantic import BaseModel, Field


class DeskripsiRequest(BaseModel):
    brand: str = Field(min_length=1, max_length=40)
    model_name: str = Field(min_length=1, max_length=80)
    specs: str = Field(default="", max_length=500)
    kondisi: Literal["new", "second"] = "new"


class DeskripsiResponse(BaseModel):
    deskripsi: str
    # "ai" hanya bila teks benar-benar hasil provider AI. "template"
    # berarti teks dibangun dari pola lokal, termasuk saat provider AI
    # tidak dikonfigurasi atau gagal. Pemanggil tidak boleh menyajikan
    # teks template sebagai tulisan AI.
    sumber: Literal["ai", "template"]
    model: Optional[str] = None
