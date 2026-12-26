# Kural Satchi Backend

FastAPI backend for audio transcription (Deepgram) and automatic speaker role detection (Gemini).

## Setup

1. Activate the virtual environment:

   - **Windows PowerShell:**
     ```powershell
     cd backend
     .\.venv\Scripts\Activate.ps1
     ```
   - **macOS / Linux:**
     ```bash
     cd backend
     source .venv/bin/activate
     ```

2. Ensure `backend/.env` contains the variables listed in `.env.example`.

## Run the server

```bash
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

## API Docs

Open `http://localhost:8000/docs` in your browser to inspect and test endpoints.

- `GET /health` — health check
- `POST /transcribe` — requires `Authorization: Bearer <Supabase access token>`, body `{ "recording_id": "..." }`
- `POST /dev/transcribe-file` — enabled only when `DEV_MODE=true` (no auth, does not save to Supabase)
