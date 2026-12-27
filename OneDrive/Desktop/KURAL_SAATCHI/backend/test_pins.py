"""Unit tests for caretaker PIN validation, hashing, and verification."""

import os
import sys
from pathlib import Path

# Provide dummy env vars if running standalone without loading all services.
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "dummy-service-key")
os.environ.setdefault("DEEPGRAM_API_KEY", "dummy-dg-key")
os.environ.setdefault("DEEPGRAM_MODEL", "nova-3")
os.environ.setdefault("GEMINI_API_KEY", "dummy-gemini-key")
os.environ.setdefault("GEMINI_MODEL", "gemini-2.5-flash")
os.environ.setdefault("PIN_PEPPER", "test-pepper-secret-value")

sys.path.insert(0, str(Path(__file__).resolve().parent))

from pins import check_pin, hash_pin, validate_new_pin  # noqa: E402


def test_hash_and_check_pin() -> None:
    stored = hash_pin("4917")
    assert stored.startswith("scrypt$")
    assert len(stored.split("$")) == 3
    assert check_pin("4917", stored) is True
    assert check_pin("4918", stored) is False
    assert check_pin("abcd", stored) is False
    assert check_pin("4917", "invalid-hash") is False

    # Same PIN produces different salts/hashes.
    stored2 = hash_pin("4917")
    assert stored != stored2
    assert check_pin("4917", stored2) is True


def test_validate_new_pin() -> None:
    weak_pins = ["0000", "1111", "9999", "1234", "4321", "0123", "9876", "1212", "8585", "123", "12345", "12a4"]
    for p in weak_pins:
        ok, msg = validate_new_pin(p)
        assert ok is False, f"Expected {p!r} to be rejected"
        assert msg

    strong_pins = ["2580", "4917", "7392", "1048"]
    for p in strong_pins:
        ok, msg = validate_new_pin(p)
        assert ok is True, f"Expected {p!r} to be accepted, got {msg}"


if __name__ == "__main__":
    test_hash_and_check_pin()
    test_validate_new_pin()
    print("All PIN tests passed!")
