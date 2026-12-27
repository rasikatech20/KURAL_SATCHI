"""Caretaker 4-digit PIN validation, scrypt hashing, and verification."""

import hashlib
import hmac
import re
import secrets

import config

SCRYPT_N = 2**14
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 32
SALT_BYTES = 16

PIN_PATTERN = re.compile(r"^\d{4}$")


def validate_new_pin(pin: str) -> tuple[bool, str]:
    """Validate that a new 4-digit PIN is not weak or trivial."""
    if not isinstance(pin, str) or not PIN_PATTERN.match(pin):
        return False, "PIN must be exactly 4 digits."

    # Reject all-identical digits like 0000, 1111, etc.
    if len(set(pin)) == 1:
        return False, "PIN cannot be all the same digit (e.g. 0000)."

    # Reject ABAB repeating pairs like 1212, 3434.
    if pin[0] == pin[2] and pin[1] == pin[3]:
        return False, "PIN cannot be a repeating pattern (e.g. 1212)."

    # Reject ascending or descending consecutive sequences like 1234, 4321, 0123.
    digits = [int(ch) for ch in pin]
    diffs = [digits[i + 1] - digits[i] for i in range(3)]
    if all(d == 1 for d in diffs) or all(d == -1 for d in diffs):
        return False, "PIN cannot be a simple sequence (e.g. 1234 or 4321)."

    return True, ""


def _pepper_pin(pin: str) -> bytes:
    return hmac.new(
        config.PIN_PEPPER.encode("utf-8"),
        pin.encode("utf-8"),
        hashlib.sha256,
    ).digest()


def hash_pin(pin: str) -> str:
    """Hash a 4-digit PIN with HMAC-SHA256 pepper + scrypt(n=2^14, r=8, p=1)."""
    salt = secrets.token_bytes(SALT_BYTES)
    peppered = _pepper_pin(pin)
    derived = hashlib.scrypt(
        peppered,
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=SCRYPT_DKLEN,
    )
    return f"scrypt${salt.hex()}${derived.hex()}"


def check_pin(pin: str, stored_hash: str) -> bool:
    """Verify a 4-digit PIN against a stored scrypt$<salt>$<hash> string."""
    if not isinstance(pin, str) or not PIN_PATTERN.match(pin):
        return False
    if not isinstance(stored_hash, str):
        return False

    parts = stored_hash.split("$")
    if len(parts) != 3 or parts[0] != "scrypt":
        return False

    try:
        salt = bytes.fromhex(parts[1])
        expected = bytes.fromhex(parts[2])
    except ValueError:
        return False

    peppered = _pepper_pin(pin)
    actual = hashlib.scrypt(
        peppered,
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=len(expected),
    )
    return hmac.compare_digest(actual, expected)
