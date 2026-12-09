# Pemeriksaan pilot Python atcell-ai-py.
# .venv dibuat sekali dengan: python3 -m venv .venv && .venv/bin/pip install -r requirements.txt

PY := $(if $(wildcard .venv/bin/python),.venv/bin/python,python3)

.PHONY: test run

test:
	PYTHONPATH=. $(PY) -m pytest -q tests

run:
	PYTHONPATH=. $(PY) -m uvicorn app.main:app --host 127.0.0.1 --port 8000
