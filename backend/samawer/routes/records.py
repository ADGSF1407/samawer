"""Encrypted health records CRUD."""

from __future__ import annotations

from datetime import datetime, timezone

from flask import Blueprint, g, jsonify, request

from samawer.config import MAX_CIPHERTEXT_LENGTH
from samawer.db import get_db
from samawer.security import ApiError, new_id, require_auth

bp = Blueprint("records", __name__, url_prefix="/api/records")

RECORD_TYPES = ("profile", "allergy", "condition", "medication", "observation")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _payload() -> tuple[str, str, str, int | None]:
    data = request.get_json(silent=True) or {}
    record_type = data.get("type")
    if record_type not in RECORD_TYPES:
        raise ApiError("invalid_type", "Type de donnée inconnu.", 400)
    ciphertext = data.get("ciphertext")
    iv = data.get("iv")
    if not isinstance(ciphertext, str) or not ciphertext:
        raise ApiError("invalid_payload", "Champ requis : ciphertext.", 400)
    if not isinstance(iv, str) or not iv:
        raise ApiError("invalid_payload", "Champ requis : iv.", 400)
    if len(ciphertext) > MAX_CIPHERTEXT_LENGTH:
        raise ApiError("payload_too_large", "Donnée trop volumineuse.", 413)
    version = data.get("version")
    if version is not None and (
        isinstance(version, bool) or not isinstance(version, int) or version < 0
    ):
        raise ApiError("invalid_payload", "Version invalide.", 400)
    return record_type, ciphertext, iv, version


def _conflict() -> ApiError:
    return ApiError(
        "conflict",
        "Cette donnée a été modifiée ailleurs. Rechargez puis réessayez.",
        409,
    )


def _check_version(row, expected: int | None) -> None:
    if expected is not None and expected != row["version"]:
        raise _conflict()


def _serialize(row) -> dict:
    return {
        "id": row["id"],
        "type": row["type"],
        "ciphertext": row["ciphertext"],
        "iv": row["iv"],
        "version": row["version"],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _owned_row(record_id: str):
    row = (
        get_db()
        .execute(
            "SELECT * FROM records WHERE id = ? AND account_id = ?",
            (record_id, g.account_id),
        )
        .fetchone()
    )
    if row is None:
        raise ApiError("not_found", "Donnée introuvable.", 404)
    return row


@bp.get("")
@require_auth
def list_records():
    record_type = request.args.get("type")
    connection = get_db()
    if record_type:
        if record_type not in RECORD_TYPES:
            raise ApiError("invalid_type", "Type de donnée inconnu.", 400)
        rows = connection.execute(
            "SELECT * FROM records WHERE account_id = ? AND type = ? ORDER BY updated_at DESC",
            (g.account_id, record_type),
        ).fetchall()
    else:
        rows = connection.execute(
            "SELECT * FROM records WHERE account_id = ? ORDER BY updated_at DESC",
            (g.account_id,),
        ).fetchall()
    return jsonify({"data": [_serialize(row) for row in rows]})


@bp.post("")
@require_auth
def create_record():
    record_type, ciphertext, iv, _version = _payload()
    record_id = new_id()
    now = _now()
    connection = get_db()
    connection.execute(
        """
        INSERT INTO records (
            id, account_id, type, ciphertext, iv, version, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 1, ?, ?)
        """,
        (record_id, g.account_id, record_type, ciphertext, iv, now, now),
    )
    connection.commit()
    return jsonify({"data": _serialize(_owned_row(record_id))}), 201


@bp.put("/<record_id>")
@require_auth
def update_record(record_id: str):
    row = _owned_row(record_id)
    record_type, ciphertext, iv, expected = _payload()
    _check_version(row, expected)
    now = _now()
    connection = get_db()
    updated = connection.execute(
        """
        UPDATE records
        SET type = ?, ciphertext = ?, iv = ?, version = version + 1, updated_at = ?
        WHERE id = ? AND account_id = ? AND version = ?
        """,
        (record_type, ciphertext, iv, now, row["id"], g.account_id, row["version"]),
    )
    if updated.rowcount != 1:
        connection.rollback()
        raise _conflict()
    connection.commit()
    return jsonify({"data": _serialize(_owned_row(record_id))})


@bp.delete("/<record_id>")
@require_auth
def delete_record(record_id: str):
    row = _owned_row(record_id)
    raw_version = request.args.get("version")
    expected: int | None = None
    if raw_version is not None:
        try:
            expected = int(raw_version)
        except ValueError as exc:
            raise ApiError("invalid_payload", "Version invalide.", 400) from exc
        if expected < 0:
            raise ApiError("invalid_payload", "Version invalide.", 400)
    _check_version(row, expected)
    connection = get_db()
    deleted = connection.execute(
        "DELETE FROM records WHERE id = ? AND account_id = ? AND version = ?",
        (row["id"], g.account_id, row["version"]),
    )
    if deleted.rowcount != 1:
        connection.rollback()
        raise _conflict()
    connection.commit()
    return "", 204
