"""Audit trail for the account owner."""

from flask import Blueprint, g, jsonify

from samawer.db import get_db
from samawer.models import Audit, Share
from samawer.security import require_auth

bp = Blueprint("audit", __name__, url_prefix="/api")


@bp.get("/audit")
@require_auth
def list_audit():
    session = get_db()
    rows = (
        session.query(Audit, Share.label)
        .join(Share, Share.id == Audit.share_id)
        .filter(Audit.account_id == g.account_id)
        .order_by(Audit.created_at.desc())
        .limit(200)
        .all()
    )

    return jsonify(
        {
            "data": [
                {
                    "id": a.id,
                    "event": a.event,
                    "created_at": a.created_at.isoformat(),
                    "label": label,
                }
                for a, label in rows
            ]
        }
    )
