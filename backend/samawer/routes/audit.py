"""Audit trail for the account owner."""

from flask import Blueprint, g, jsonify

from samawer.db import get_db
from samawer.security import require_auth

bp = Blueprint("audit", __name__, url_prefix="/api")


@bp.get("/audit")
@require_auth
def list_audit():
    rows = (
        get_db()
        .execute(
            """
        SELECT a.id, a.event, a.created_at, s.label
        FROM audit a
        JOIN shares s ON s.id = a.share_id
        WHERE a.account_id = ?
        ORDER BY a.created_at DESC
        LIMIT 200
        """,
            (g.account_id,),
        )
        .fetchall()
    )
    return jsonify({"data": [dict(row) for row in rows]})
