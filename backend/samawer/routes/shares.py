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
from samawer.models import Audit, Share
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


def _now():
    # Naive UTC: SQLite strips tzinfo on round-trip, so comparisons stay consistent.
    return datetime.now(timezone.utc).replace(tzinfo=None)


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
    
    session = get_db()
    share = Share(
        id=share_id,
        account_id=g.account_id,
        token_hash=token_digest(token),
        label=label,
        ciphertext=ciphertext,
        iv=iv,
        expires_at=expires,
        revoked=0,
        created_at=created
    )
    session.add(share)
    session.commit()
    
    return (
        jsonify(
            {
                "data": {
                    "id": share_id,
                    "token": token,
                    "label": label,
                    "expires_at": expires.isoformat(),
                }
            }
        ),
        201,
    )


@bp.get("/shares")
@require_auth
def list_shares():
    shares = (
        get_db()
        .query(Share)
        .filter(Share.account_id == g.account_id)
        .order_by(Share.created_at.desc())
        .all()
    )
    return jsonify(
        {
            "data": [
                {
                    "id": s.id,
                    "label": s.label,
                    "expires_at": s.expires_at.isoformat(),
                    "revoked": s.revoked,
                    "created_at": s.created_at.isoformat(),
                }
                for s in shares
            ]
        }
    )


@bp.delete("/shares/<share_id>")
@require_auth
def revoke_share(share_id: str):
    session = get_db()
    share = (
        session.query(Share)
        .filter(Share.id == share_id, Share.account_id == g.account_id)
        .first()
    )
    if share is None:
        raise ApiError("not_found", "Partage introuvable.", 404)
    share.revoked = 1
    session.commit()
    return "", 204


@bp.get("/public/shares/<token>")
def read_share(token: str):
    check_rate_limit(f"public-share:{client_ip()}", 120, 60)
    digest = token_digest(token)
    session = get_db()
    share = session.query(Share).filter(Share.token_hash == digest).first()
    
    if share is None:
        raise ApiError("not_found", "Partage introuvable.", 404)
    if share.revoked:
        raise ApiError("revoked", "Ce partage a été révoqué.", 410)
    if share.expires_at <= _now():
        raise ApiError("expired", "Ce partage a expiré.", 410)

    audit = Audit(
        share_id=share.id,
        account_id=share.account_id,
        event='view',
        ip=client_ip(),
        user_agent=(request.headers.get("User-Agent") or "")[:300],
        created_at=_now()
    )
    session.add(audit)
    session.commit()
    
    return jsonify(
        {
            "data": {
                "ciphertext": share.ciphertext,
                "iv": share.iv,
                "label": share.label,
                "expires_at": share.expires_at.isoformat(),
            }
        }
    )
