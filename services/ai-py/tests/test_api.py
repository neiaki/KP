import os

os.environ.pop("AI_PROVIDER", None)

from fastapi.testclient import TestClient

import app.main as main_module
from app.main import app
from app.provider import TemplateProvider, teks_template
from app.models import DeskripsiRequest

client = TestClient(app)


def test_health_tanpa_kredensial():
    response = client.get("/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "atcell-ai-py"
    assert body["provider"] == "template"


def test_deskripsi_template_dari_permormintaan():
    response = client.post(
        "/deskripsi-produk",
        json={
            "brand": "Samsung",
            "model_name": "Galaxy S24",
            "specs": "256 GB",
            "kondisi": "second",
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["sumber"] == "template"
    assert "Samsung Galaxy S24" in body["deskripsi"]
    assert "256 GB" in body["deskripsi"]


def test_deskripsi_validasi_menolak_field_kosong():
    response = client.post("/deskripsi-produk", json={"brand": "", "model_name": ""})
    assert response.status_code == 422


class ProviderSelaluGagal:
    nama = "palsu-gagal"

    def generate(self, req):
        raise RuntimeError("meledak")


class ProviderPalsuSukses:
    nama = "palsu-sukses"

    def generate(self, req):
        return "Teks dari provider palsu."


def test_provider_gagal_jatuh_ke_template_jujur(monkeypatch):
    monkeypatch.setattr(main_module, "get_provider", lambda: ProviderSelaluGagal())
    response = client.post(
        "/deskripsi-produk",
        json={"brand": "Apple", "model_name": "iPhone 15", "specs": "", "kondisi": "new"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["sumber"] == "template"
    assert "iPhone 15" in body["deskripsi"]


def test_provider_sukses_dilabeli_ai(monkeypatch):
    monkeypatch.setattr(main_module, "get_provider", lambda: ProviderPalsuSukses())
    response = client.post(
        "/deskripsi-produk",
        json={"brand": "Apple", "model_name": "iPhone 15", "specs": "", "kondisi": "new"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["sumber"] == "ai"
    assert body["deskripsi"] == "Teks dari provider palsu."


def test_token_service_wajib_bila_env_terisi(monkeypatch):
    monkeypatch.setenv("AI_SERVICE_TOKEN", "token-uji")
    payload = {"brand": "Apple", "model_name": "iPhone 15", "specs": "", "kondisi": "new"}
    assert client.post("/deskripsi-produk", json=payload).status_code == 401
    assert client.post(
        "/deskripsi-produk", json=payload, headers={"X-AI-Service-Token": "salah"}
    ).status_code == 401
    assert client.post(
        "/deskripsi-produk", json=payload, headers={"X-AI-Service-Token": "token-uji"}
    ).status_code == 200
    # Healthcheck tetap terbuka: ia tidak membawa data sensitif dan
    # dibutuhkan Coolify saat service dipromosikan nanti.
    assert client.get("/health").status_code == 200


def test_provider_ai_tanpa_token_ditolak_fail_closed(monkeypatch):
    monkeypatch.delenv("AI_SERVICE_TOKEN", raising=False)
    monkeypatch.setenv("AI_PROVIDER", "openai-compatible")
    payload = {"brand": "Apple", "model_name": "iPhone 15", "specs": "", "kondisi": "new"}
    response = client.post("/deskripsi-produk", json=payload)
    assert response.status_code == 503


def test_template_provider_deterministik():
    req = DeskripsiRequest(brand="Xiaomi", model_name="Redmi Note 13", specs="128 GB", kondisi="new")
    provider = TemplateProvider()
    assert provider.generate(req) == teks_template(req)
    assert "Redmi Note 13" in provider.generate(req)
