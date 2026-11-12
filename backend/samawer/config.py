"""Application configuration."""

from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent


def _dist_dir() -> Path:
    override = os.environ.get("SAMAWER_DIST")
    if override:
        return Path(override)
    candidates = [
        BASE_DIR.parents[1] / "frontend" / "dist",
        BASE_DIR.parent / "frontend" / "dist",
    ]
    for candidate in candidates:
        if candidate.is_dir():
            return candidate
    return candidates[0]


DIST_DIR = _dist_dir()

PHONE_PATTERN = r"^\+?[0-9]{8,15}$"
MAX_CIPHERTEXT_LENGTH = 1_000_000
MAX_LABEL_LENGTH = 80
DEFAULT_SHARE_TTL = 24 * 60 * 60
MAX_SHARE_TTL = 30 * 24 * 60 * 60
TOKEN_MAX_AGE = 7 * 24 * 60 * 60
DEFAULT_HSTS_SECONDS = 365 * 24 * 60 * 60


def _trusted_proxies() -> tuple[str, ...]:
    raw = os.environ.get("SAMAWER_TRUSTED_PROXIES", "")
    return tuple(item.strip() for item in raw.split(",") if item.strip())


def _hsts_seconds() -> int:
    raw = os.environ.get("SAMAWER_HSTS_SECONDS")
    if raw is not None:
        try:
            return max(0, int(raw))
        except ValueError:
            return 0
    production = os.environ.get("SAMAWER_ENV", "development").lower() == "production"
    return DEFAULT_HSTS_SECONDS if production else 0


def default_config() -> dict:
    return {
        "SECRET_KEY": os.environ.get("SAMAWER_SECRET_KEY", "dev-secret-change-me"),
        "DATABASE": os.environ.get(
            "SAMAWER_DATABASE",
            os.path.join(BASE_DIR.parents[1], "instance", "samawer.db"),
        ),
        "DATABASE_URL": os.environ.get("SAMAWER_DATABASE_URL") or None,
        "TOKEN_MAX_AGE": TOKEN_MAX_AGE,
        "TRUSTED_PROXIES": _trusted_proxies(),
        "HSTS_SECONDS": _hsts_seconds(),
        "TESTING": False,
    }
