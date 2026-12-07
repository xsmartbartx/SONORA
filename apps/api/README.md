# SONORA API

## Run locally

```bash
cd apps/api
python -m venv .venv
# Activate the virtual environment, then:
pip install -r requirements.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Health check: `GET /health`.

The demo generation provider deliberately returns `not_configured`; it does not generate audio. Configure a real provider adapter before exposing generation to users.
