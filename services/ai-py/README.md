# atcell-ai-py (pilot Python)

Service mikro Python pertama di proyek ini, dan memang ditempatkan di
wilayah yang menjadi kekuatan Python: pekerjaan AI dan data. Bukan
tugas yang dipaksakan ke Python, melainkan tugas yang ekosistem
text/ML-nya paling matang di Python.

## Yang dikerjakan service ini

Satu endpoint berguna: `POST /deskripsi-produk` menerima merek, model,
spesifikasi, dan kondisi, lalu mengembalikan draf deskripsi katalog
Bahasa Indonesia **dengan label sumbernya**:

- `sumber: "ai"` hanya bila teks benar-benar datang dari provider AI.
- `sumber: "template"` bila teks dibangun dari pola lokal. Ini terjadi
  saat provider tidak dikonfigurasi, API key kosong, atau provider
  gagal. Kegagalan provider tidak pernah menjadi error mentah.

Kontrak lengkap tersedia otomatis di endpoint dokumentasi FastAPI
(`/docs`) selama service berjalan. Service ini tidak membaca atau
menulis database mana pun: ia menerima data pada request dan menjawab
satu draf. Keputusan memakai drafnya tetap di Next.js dan manusia.

## Environment

| Variabel | Default | Fungsi |
|---|---|---|
| `AI_PROVIDER` | `template` | `openai-compatible` untuk memakai endpoint chat completions |
| `AI_BASE_URL` | `https://api.openai.com/v1` | Basis URL endpoint kompatibel OpenAI, termasuk gateway pihak ketiga |
| `AI_API_KEY` | kosong | Kunci provider. Tidak pernah di-log dan tidak pernah masuk repo |
| `AI_MODEL` | `gpt-4o-mini` | Nama model pada provider |
| `SERVICE_VERSION` | `dev` | Label versi untuk laporan health |
| `AI_SERVICE_TOKEN` | kosong | Bila terisi, endpoint deskripsi wajib header `X-AI-Service-Token` yang sama dan dokumentasi `/docs` dimatikan. Bila provider AI aktif (`AI_PROVIDER=openai-compatible`) token ini wajib: service menolak dengan 503 daripada terbuka. `/health` tetap terbuka untuk healthcheck |

## Menjalankan

```bash
cd services/ai-py
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt -r requirements-dev.txt
.venv/bin/python -m pytest -q tests
.venv/bin/python -m uvicorn app.main:app --port 8000
curl -s localhost:8000/health
curl -s -X POST localhost:8000/deskripsi-produk \
  -H 'content-type: application/json' \
  -d '{"brand":"Samsung","model_name":"Galaxy S24","specs":"256 GB","kondisi":"second"}'
```

Dengan Docker:

```bash
docker build -t atcell-ai-py services/ai-py
docker run --rm -p 8000:8000 atcell-ai-py
```

## Status integrasi dan syarat promosi

Service ini **belum dipanggil aplikasi Next.js** dan belum berjalan di
Coolify. Itu disengaja: pilot membuktikan kontrak dan perilaku fallback
dulu. Promosi ke pemakaian nyata berarti semua ini terpenuhi:

1. Tombol/fitur portal yang memakainya disetujui owner sebagai fitur
   produk, dengan teks `sumber: "template"` yang tampil jujur sebagai
   draf otomatis, bukan sebagai tulisan AI.
2. Kunci provider dipasang sebagai secret di platform deploy, service
   berjalan sebagai resource Coolify terpisah dengan healthcheck
   `/health`, dan panggilan dari Next memakai timeout pendek plus
   fallback template di sisi Next bila service mati.
3. Biaya provider dicatat (request dan token bila provider
   melaporkannya) sebelum fitur dibuka untuk staf secara rutin.

## Merawat service ini

- Dependensi dibekukan di `requirements.txt` hasil `pip freeze`.
  Perbarui dengan sadar: naikkan satu grup, jalankan test, lalu commit
  lockfile baru bersama perubahan alasannya.
- Test tidak membutuhkan jaringan atau kunci apa pun: provider AI
  dipalsukan di test, dan jalur gagal-provider diuji jatuh ke template.
- Python lokal bebas selama 3.11 ke atas; image Docker mem-pin
  `python:3.13-slim`. Perbedaan versi minor tidak masalah selama test
  hijau di keduanya, dan perbedaan itulah yang dijaga CI workflow
  `ai-py.yml` bila sudah terdaftar di GitHub.
