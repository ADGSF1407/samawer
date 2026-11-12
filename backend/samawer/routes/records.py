"""Encrypted health records CRUD."""

from __future__ import annotations

from datetime import datetime, timezone

from flask import Blueprint, g, jsonify, request

from samawer.config import MAX_CIPHERTEXT_LENGTH
from samawer.db import get_db
from samawer.models import Record
from samawer.security import ApiError, new_id, require_auth

bp = Blueprint("records", __name__, url_prefix="/api/records")

RECORD_TYPES = ("profile", "allergy", "condition", "medication", "observation")

def _now() -> datetime:
    # Naive UTC: SQLite strips tzinfo on round-trip, so comparisons stay consistent.
    return datetime.now(timezone.utc).replace(tzinfo=None)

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

def _check_version(record: Record, expected: int | None) -> None:
    if expected is not None and expected != record.version:
        raise _conflict()

def _serialize(record: Record) -> dict:
    return {
        "id": record.id,
        "type": record.type,
        "ciphertext": record.ciphertext,
        "iv": record.iv,
        "version": record.version,
        "created_at": record.created_at.isoformat(),
        "updated_at": record.updated_at.isoformat(),
    }

@bp.get("")
@require_auth
def list_records():
    record_type = request.args.get("type")
    session = get_db()
    query = session.query(Record).filter(Record.account_id == g.account_id)
    if record_type:
        if record_type not in RECORD_TYPES:
            raise ApiError("invalid_type", "Type de donnée inconnu.", 400)
        query = query.filter(Record.type == record_type)
    rows = query.order_by(Record.updated_at.desc()).all()
    return jsonify({"data": [_serialize(row) for row in rows]})

@bp.post("")
@require_auth
def create_record():
    record_type, ciphertext, iv, _version = _payload()
    session = get_db()
    record = Record(
        id=new_id(),
        account_id=g.account_id,
        type=record_type,
        ciphertext=ciphertext,
        iv=iv,
        version=1,
        created_at=_now(),
        updated_at=_now()
    )
    session.add(record)
    session.commit()
    return jsonify({"data": _serialize(record)}), 201

@bp.put("/<record_id>")
@require_auth
def update_record(record_id: str):
    session = get_db()
    record = (
        session.query(Record)
        .filter(Record.id == record_id, Record.account_id == g.account_id)
        .first()
    )
    if not record:
        raise ApiError("not_found", "Donnée introuvable.", 404)
    
    record_type, ciphertext, iv, expected = _payload()
    _check_version(record, expected)
    
    record.type = record_type
    record.ciphertext = ciphertext
    record.iv = iv
    record.version += 1
    record.updated_at = _now()
    session.commit()
    return jsonify({"data": _serialize(record)})

@bp.delete("/<record_id>")
@require_auth
def delete_record(record_id: str):
    session = get_db()
    record = (
        session.query(Record)
        .filter(Record.id == record_id, Record.account_id == g.account_id)
        .first()
    )
    if not record:
        raise ApiError("not_found", "Donnée introuvable.", 404)

    raw_version = request.args.get("version")
    expected: int | None = None
    if raw_version is not None:
        try:
            expected = int(raw_version)
        except ValueError as exc:
            raise ApiError("invalid_payload", "Version invalide.", 400) from exc
    
    _check_version(record, expected)
    session.delete(record)
    session.commit()
    return "", 204
