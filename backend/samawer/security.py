"""Security helpers: hashing, tokens and authentication guards."""

from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import time
from collections.abc import Callable
from functools import wraps

from flask import current_app, g, jsonify, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

from samawer.config import PHONE_PATTERN
from samawer.db import get_db
from samawer.models import Account, RateLimit

_AUTH_ITERATIONS = 200_000


class ApiError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        status: int = 400,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.headers = headers or {}


def client_ip() -> str:
    """Return the caller IP, honoring X-Forwarded-For only from trusted proxies."""
    remote = request.remote_addr or "unknown"
    trusted = current_app.config.get("TRUSTED_PROXIES") or ()
    if remote not in trusted:
        return remote
    forwarded = request.headers.get("X-Forwarded-For", "")
    candidate = forwarded.split(",")[0].strip()
    return candidate or remote


def normalize_phone(raw: str | None) -> str:
    phone = (raw or "").strip().replace(" ", "").replace("-", "")
    if not re.fullmatch(PHONE_PATTERN, phone):
        raise ApiError("invalid_phone", "Numéro de téléphone invalide.", 400)
    return phone


def hash_auth_key(auth_key: str, salt: str) -> str:
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        auth_key.encode("utf-8"),
        salt.encode("utf-8"),
        _AUTH_ITERATIONS,
    )
    return digest.hex()


def verify_auth_key(auth_key: str, salt: str, expected: str) -> bool:
    return hmac.compare_digest(hash_auth_key(auth_key, salt), expected)


def _serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="samawer-session")


def issue_token(account_id: str, session_version: int = 0) -> str:
    return _serializer().dumps({"account_id": account_id, "sv": session_version})


def read_token(token: str) -> tuple[str, int]:
    try:
        payload = _serializer().loads(token, max_age=current_app.config["TOKEN_MAX_AGE"])
    except SignatureExpired as exc:
        raise ApiError("token_expired", "Session expirée.", 401) from exc
    except BadSignature as exc:
        raise ApiError("invalid_token", "Jeton invalide.", 401) from exc
    return payload["account_id"], int(payload.get("sv", 0))


def new_id() -> str:
    return secrets.token_urlsafe(16)


def new_token() -> str:
    return secrets.token_urlsafe(32)


def token_digest(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def require_auth(view: Callable):
    @wraps(view)
    def wrapper(*args, **kwargs):
        header = request.headers.get("Authorization", "")
        if not header.startswith("Bearer "):
            raise ApiError("unauthorized", "Authentification requise.", 401)
        account_id, version = read_token(header[7:])
        session = get_db()
        account = session.get(Account, account_id)
        if account is None or account.session_version != version:
            raise ApiError("session_expired", "Session expirée.", 401)
        g.account_id = account_id
        return view(*args, **kwargs)

    return wrapper


def check_rate_limit(bucket: str, limit: int, window_seconds: int) -> None:
    """Fixed-window rate limit backed by SQLAlchemy."""
    now = int(time.time())
    session = get_db()
    row = session.get(RateLimit, bucket)
    if row is None or row.reset_at <= now:
        if row is None:
            session.add(RateLimit(bucket=bucket, count=1, reset_at=now + window_seconds))
        else:
            row.count = 1
            row.reset_at = now + window_seconds
        session.commit()
        return
    if row.count >= limit:
        retry_after = max(1, row.reset_at - now)
        raise ApiError(
            "rate_limited",
            "Trop de tentatives. Réessayez plus tard.",
            429,
            headers={"Retry-After": str(retry_after)},
        )
    row.count += 1
    session.commit()


def reset_rate_limit(bucket: str) -> None:
    """Clear a rate-limit bucket, e.g. after a successful authentication."""
    session = get_db()
    row = session.get(RateLimit, bucket)
    if row is not None:
        session.delete(row)
        session.commit()


def error_response(error: ApiError):
    response = jsonify({"error": {"code": error.code, "message": error.message}})
    for name, value in error.headers.items():
        response.headers[name] = value
    return response, error.status
