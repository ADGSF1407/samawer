"""Temporary encrypted shares and their public consumption."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from flask import Blueprint, g, jsonify, request

from samawer.config import (
    DEFAULT_SHARE_TTL,
    MAX_CIPHERTEXT_LENGTH,
    MAX_LABEL_LENGTH,
    MAX_SHARE_TTL,
)
from samawer.db import get_db
from samawer.security import (
    ApiError,
    check_rate_limit,
    client_ip,
    new_id,
    new_token,
    require_auth,
    token_digest,
)

bp = Blueprint("shares", __name__, url_prefix="/api")

_ALLOWED_TTLS = (15 * 60, 24 * 60 * 60, 7 * 24 * 60 * 60)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(value: datetime) -> str:
    return value.isoformat()


@bp.post("/shares")
@require_auth
def create_share():
    data = request.get_json(silent=True) or {}
    ciphertext = data.get("ciphertext")
    iv = data.get("iv")
    label = (data.get("label") or "Partage").strip()
    if not isinstance(ciphertext, str) or not ciphertext:
        raise ApiError("invalid_payload", "Champ requis : ciphertext.", 400)
    if not isinstance(iv, str) or not iv:
        raise ApiError("invalid_payload", "Champ requis : iv.", 400)
    if len(ciphertext) > MAX_CIPHERTEXT_LENGTH:
        raise ApiError("payload_too_large", "Partage trop volumineux.", 413)
    if len(label) > MAX_LABEL_LENGTH:
        raise ApiError("invalid_payload", "Libellé trop long.", 400)

    ttl = data.get("expires_in", DEFAULT_SHARE_TTL)
    if not isinstance(ttl, int) or ttl not in _ALLOWED_TTLS or ttl > MAX_SHARE_TTL:
        raise ApiError("invalid_ttl", "Durée de partage invalide.", 400)

    token = new_token()
    share_id = new_id()
    created = _now()
    expires = created + timedelta(seconds=ttl)
    connection = get_db()
    connection.execute(
        """
        INSERT INTO shares (
            id, account_id, token_hash, label, ciphertext, iv, expires_at, revoked, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
        """,
        (
            share_id,
            g.account_id,
            token_digest(token),
            label,
            ciphertext,
            iv,
            _iso(expires),
            _iso(created),
        ),
    )
    connection.commit()
    return (
        jsonify(
            {
                "data": {
                    "id": share_id,
                    "token": token,
                    "label": label,
                    "expires_at": _iso(expires),
                }
            }
        ),
        201,
    )


@bp.get("/shares")
@require_auth
def list_shares():
    rows = (
        get_db()
        .execute(
            """
        SELECT id, label, expires_at, revoked, created_at
        FROM shares WHERE account_id = ? ORDER BY created_at DESC
        """,
            (g.account_id,),
        )
        .fetchall()
    )
    return jsonify({"data": [dict(row) for row in rows]})


@bp.delete("/shares/<share_id>")
@require_auth
def revoke_share(share_id: str):
    connection = get_db()
    row = connection.execute(
        "SELECT id FROM shares WHERE id = ? AND account_id = ?", (share_id, g.account_id)
    ).fetchone()
    if row is None:
        raise ApiError("not_found", "Partage introuvable.", 404)
    connection.execute("UPDATE shares SET revoked = 1 WHERE id = ?", (share_id,))
    connection.commit()
    return "", 204


@bp.get("/public/shares/<token>")
def read_share(token: str):
    check_rate_limit(f"public-share:{client_ip()}", 120, 60)
    digest = token_digest(token)
    connection = get_db()
    row = connection.execute("SELECT * FROM shares WHERE token_hash = ?", (digest,)).fetchone()
    if row is None:
        raise ApiError("not_found", "Partage introuvable.", 404)
    if row["revoked"]:
        raise ApiError("revoked", "Ce partage a été révoqué.", 410)
    if datetime.fromisoformat(row["expires_at"]) <= _now():
        raise ApiError("expired", "Ce partage a expiré.", 410)

    connection.execute(
        """
        INSERT INTO audit (share_id, account_id, event, ip, user_agent, created_at)
        VALUES (?, ?, 'view', ?, ?, ?)
        """,
        (
            row["id"],
            row["account_id"],
            client_ip(),
            (request.headers.get("User-Agent") or "")[:300],
            _iso(_now()),
        ),
    )
    connection.commit()
    return jsonify(
        {
            "data": {
                "ciphertext": row["ciphertext"],
                "iv": row["iv"],
                "label": row["label"],
                "expires_at": row["expires_at"],
            }
        }
    )
