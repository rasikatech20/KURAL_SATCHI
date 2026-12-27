"""Load and validate environment variables for the backend."""
# TO LOAD TEH ENVIRONMENT VARIABLES FROM .env
import os
from pathlib import Path
from dotenv import load_dotenv

# Load backend/.env relative to this file so uvicorn works from any cwd.
load_dotenv(Path(__file__).resolve().parent / ".env")

REQUIRED_VARS = [
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "DEEPGRAM_API_KEY",
    "DEEPGRAM_MODEL",
    "GEMINI_API_KEY",
    "GEMINI_MODEL",
    "PIN_PEPPER",
]


def _require(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise RuntimeError(f"Missing required environment variable: {name}")
    return value


missing = [name for name in REQUIRED_VARS if not os.getenv(name, "").strip()]
if missing:
    raise RuntimeError(
        "Missing required environment variables in backend/.env: " + ", ".join(missing)
    )

SUPABASE_URL: str = _require("SUPABASE_URL")
SUPABASE_SERVICE_ROLE_KEY: str = _require("SUPABASE_SERVICE_ROLE_KEY")
DEEPGRAM_API_KEY: str = _require("DEEPGRAM_API_KEY")
DEEPGRAM_MODEL: str = _require("DEEPGRAM_MODEL")
GEMINI_API_KEY: str = _require("GEMINI_API_KEY")
GEMINI_MODEL: str = _require("GEMINI_MODEL")
PIN_PEPPER: str = _require("PIN_PEPPER")
DEV_MODE: bool = os.getenv("DEV_MODE", "false").strip().lower() in ("true", "1", "yes")
