"""Authentication and account bootstrap."""

from __future__ import annotations

import hmac
from datetime import datetime, timezone

from flask import Blueprint, g, jsonify, request
from sqlalchemy import func

from samawer.db import get_db
from samawer.models import Account, Audit, Record, Rotation, RotationItem, Share
from samawer.security import (
    ApiError,
    check_rate_limit,
    client_ip,
    hash_auth_key,
    issue_token,
    new_id,
    normalize_phone,
    require_auth,
    reset_rate_limit,
    verify_auth_key,
)

bp = Blueprint("auth", __name__, url_prefix="/api/auth")

_REQUIRED_FIELDS = (
    "auth_salt",
    "auth_key",
    "kdf_salt",
    "wrapped_dek",
    "recovery_wrapped_dek",
    "recovery_hash",
)

_RESET_FIELDS = (
    "auth_salt",
    "auth_key",
    "kdf_salt",
    "wrapped_dek",
    "recovery_wrapped_dek",
    "new_recovery_hash",
)

_PIN_FIELDS = (
    "auth_salt",
    "auth_key",
    "wrapped_dek",
)

_MAX_ROTATION_CHUNK = 200


def _optional_string(payload: dict, field: str, max_length: int = 20_000) -> str | None:
    value = payload.get(field)
    if value is None:
        return None
    if not isinstance(value, str) or not value.strip():
        raise ApiError("invalid_payload", f"Champ invalide : {field}.", 400)
    if len(value) > max_length:
        raise ApiError("invalid_payload", f"Champ trop long : {field}.", 400)
    return value.strip()


def _now() -> datetime:
    # Naive UTC: SQLite strips tzinfo on round-trip, so comparisons stay consistent.
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _require_string(payload: dict, field: str, max_length: int = 20_000) -> str:
    value = payload.get(field)
    if not isinstance(value, str) or not value.strip():
        raise ApiError("invalid_payload", f"Champ requis : {field}.", 400)
    if len(value) > max_length:
        raise ApiError("invalid_payload", f"Champ trop long : {field}.", 400)
    return value.strip()


def _limit(scope: str, limit: int, window: int) -> None:
    check_rate_limit(f"{scope}:{client_ip()}", limit, window)


def _limit_account(scope: str, key: str, limit: int, window: int) -> None:
    check_rate_limit(f"{scope}:account:{key}", limit, window)


def _reset_account(scope: str, key: str) -> None:
    reset_rate_limit(f"{scope}:account:{key}")


def _invalid_recovery() -> ApiError:
    return ApiError("invalid_recovery", "Téléphone ou phrase de récupération incorrects.", 401)


@bp.post("/register")
def register():
    _limit("register", 10, 3600)
    payload = request.get_json(silent=True) or {}
    phone = normalize_phone(payload.get("phone"))
    values = {field: _require_string(payload, field) for field in _REQUIRED_FIELDS}
    record_key = _optional_string(payload, "record_key")

    session = get_db()
    if session.query(Account).filter(Account.phone == phone).first():
        raise ApiError("phone_taken", "Ce numéro est déjà enregistré.", 409)

    account = Account(
        id=new_id(),
        phone=phone,
        auth_salt=values["auth_salt"],
        auth_hash=hash_auth_key(values["auth_key"], values["auth_salt"]),
        kdf_salt=values["kdf_salt"],
        wrapped_dek=values["wrapped_dek"],
        record_key=record_key,
        recovery_wrapped_dek=values["recovery_wrapped_dek"],
        recovery_hash=values["recovery_hash"],
        session_version=0,
        created_at=_now(),
    )
    session.add(account)
    session.commit()
    return jsonify({"data": {"token": issue_token(account.id), "account_id": account.id}}), 201


@bp.get("/salts")
def salts():
    _limit("salts", 60, 60)
    phone = normalize_phone(request.args.get("phone"))
    account = get_db().query(Account).filter(Account.phone == phone).first()
    if account is None:
        raise ApiError("not_found", "Aucun compte pour ce numéro.", 404)
    return jsonify({"data": {"auth_salt": account.auth_salt, "kdf_salt": account.kdf_salt}})


@bp.post("/login")
def login():
    _limit("login", 10, 60)
    payload = request.get_json(silent=True) or {}
    phone = normalize_phone(payload.get("phone"))
    auth_key = _require_string(payload, "auth_key")

    account = get_db().query(Account).filter(Account.phone == phone).first()
    if account is None or not verify_auth_key(auth_key, account.auth_salt, account.auth_hash):
        _limit_account("login", phone, 10, 60)
        raise ApiError("invalid_credentials", "Numéro ou code incorrect.", 401)

    _reset_account("login", phone)

    return jsonify(
        {
            "data": {
                "token": issue_token(account.id, account.session_version),
                "account_id": account.id,
                "wrapped_dek": account.wrapped_dek,
                "record_key": account.record_key,
                "kdf_salt": account.kdf_salt,
            }
        }
    )


@bp.post("/recover/prepare")
def recover_prepare():
    _limit("recover", 10, 900)
    payload = request.get_json(silent=True) or {}
    phone = normalize_phone(payload.get("phone"))
    _limit_account("recover", phone, 10, 900)
    verifier = _require_string(payload, "recovery_hash", 200)

    account = get_db().query(Account).filter(Account.phone == phone).first()
    if account is None or not account.recovery_hash:
        raise _invalid_recovery()
    if not hmac.compare_digest(account.recovery_hash, verifier):
        raise _invalid_recovery()
    return jsonify(
        {
            "data": {
                "kdf_salt": account.kdf_salt,
                "recovery_wrapped_dek": account.recovery_wrapped_dek,
                "record_key": account.record_key,
            }
        }
    )


@bp.post("/recover")
def recover():
    _limit("recover", 10, 900)
    payload = request.get_json(silent=True) or {}
    phone = normalize_phone(payload.get("phone"))
    _limit_account("recover", phone, 10, 900)
    current = _require_string(payload, "recovery_hash", 200)
    values = {field: _require_string(payload, field) for field in _RESET_FIELDS}
    record_key = _optional_string(payload, "record_key")

    session = get_db()
    account = session.query(Account).filter(Account.phone == phone).first()
    if account is None or not account.recovery_hash:
        raise _invalid_recovery()
    if not hmac.compare_digest(account.recovery_hash, current):
        raise _invalid_recovery()

    account.session_version += 1
    account.auth_salt = values["auth_salt"]
    account.auth_hash = hash_auth_key(values["auth_key"], values["auth_salt"])
    account.kdf_salt = values["kdf_salt"]
    account.wrapped_dek = values["wrapped_dek"]
    if record_key is not None:
        account.record_key = record_key
    account.recovery_wrapped_dek = values["recovery_wrapped_dek"]
    account.recovery_hash = values["new_recovery_hash"]

    session.commit()
    return jsonify(
        {
            "data": {
                "token": issue_token(account.id, account.session_version),
                "account_id": account.id,
            }
        }
    )


@bp.post("/pin")
@require_auth
def change_pin():
    _limit("pin", 10, 3600)
    _limit_account("pin", g.account_id, 10, 3600)
    payload = request.get_json(silent=True) or {}
    values = {field: _require_string(payload, field) for field in _PIN_FIELDS}

    session = get_db()
    account = session.query(Account).filter(Account.id == g.account_id).first()
    if account is None:
        raise ApiError("not_found", "Compte introuvable.", 404)

    account.session_version += 1
    account.auth_salt = values["auth_salt"]
    account.auth_hash = hash_auth_key(values["auth_key"], values["auth_salt"])
    account.wrapped_dek = values["wrapped_dek"]

    session.commit()
    return jsonify(
        {
            "data": {
                "token": issue_token(account.id, account.session_version),
                "account_id": account.id,
            }
        }
    )


def _rotation_items(payload: dict) -> list[tuple[str, str, str]]:
    items = payload.get("records")
    if not isinstance(items, list):
        raise ApiError("invalid_payload", "Champ requis : records.", 400)
    if len(items) > _MAX_ROTATION_CHUNK:
        raise ApiError("payload_too_large", "Trop d'enregistrements par lot.", 413)

    rows: list[tuple[str, str, str]] = []
    for item in items:
        if not isinstance(item, dict):
            raise ApiError("invalid_payload", "Enregistrement invalide.", 400)
        rows.append(
            (
                _require_string(item, "id", 200),
                _require_string(item, "ciphertext"),
                _require_string(item, "iv", 200),
            )
        )
    ids = [row[0] for row in rows]
    if len(set(ids)) != len(ids):
        raise ApiError("invalid_payload", "Identifiants dupliqués.", 400)
    return rows


def _rotation(session, rotation_id: str) -> Rotation:
    rotation = (
        session.query(Rotation)
        .filter(Rotation.id == rotation_id, Rotation.account_id == g.account_id)
        .first()
    )
    if rotation is None:
        raise ApiError("not_found", "Rotation introuvable ou expirée.", 404)
    return rotation


@bp.post("/rotate/prepare")
@require_auth
def rotate_prepare():
    _limit("rotate", 10, 3600)
    _limit_account("rotate", g.account_id, 10, 3600)
    payload = request.get_json(silent=True) or {}
    record_key = _require_string(payload, "record_key")

    session = get_db()
    session.query(Rotation).filter(Rotation.account_id == g.account_id).delete()
    rotation_id = new_id()
    session.add(
        Rotation(
            id=rotation_id,
            account_id=g.account_id,
            record_key=record_key,
            created_at=_now(),
        )
    )
    session.commit()
    return jsonify({"data": {"rotation_id": rotation_id}}), 201


@bp.post("/rotate/chunk")
@require_auth
def rotate_chunk():
    payload = request.get_json(silent=True) or {}
    rotation_id = _require_string(payload, "rotation_id", 200)
    rows = _rotation_items(payload)

    session = get_db()
    _rotation(session, rotation_id)
    if rows:
        ids = [row[0] for row in rows]
        existing = {
            record_id
            for (record_id,) in session.query(Record.id).filter(
                Record.account_id == g.account_id, Record.id.in_(ids)
            )
        }
        if existing != set(ids):
            raise ApiError("conflict", "Le dossier a changé. Rechargez et réessayez.", 409)
        for record_id, ciphertext, iv in rows:
            item = session.get(RotationItem, (rotation_id, record_id))
            if item is None:
                session.add(
                    RotationItem(
                        rotation_id=rotation_id,
                        record_id=record_id,
                        ciphertext=ciphertext,
                        iv=iv,
                    )
                )
            else:
                item.ciphertext = ciphertext
                item.iv = iv
        session.commit()

    staged = (
        session.query(func.count(RotationItem.record_id))
        .filter(RotationItem.rotation_id == rotation_id)
        .scalar()
    )
    return jsonify({"data": {"staged": staged}})


@bp.post("/rotate/finalize")
@require_auth
def rotate_finalize():
    payload = request.get_json(silent=True) or {}
    rotation_id = _require_string(payload, "rotation_id", 200)

    session = get_db()
    try:
        rotation = _rotation(session, rotation_id)
        current = (
            session.query(func.count(Record.id)).filter(Record.account_id == g.account_id).scalar()
        )
        staged = (
            session.query(func.count(RotationItem.record_id))
            .filter(RotationItem.rotation_id == rotation_id)
            .scalar()
        )

        if current != staged:
            raise ApiError("conflict", "Le dossier a changé. Rechargez et réessayez.", 409)

        missing = (
            session.query(RotationItem.record_id)
            .outerjoin(
                Record,
                (Record.id == RotationItem.record_id) & (Record.account_id == g.account_id),
            )
            .filter(RotationItem.rotation_id == rotation_id, Record.id.is_(None))
            .first()
        )
        if missing is not None:
            raise ApiError("conflict", "Le dossier a changé. Rechargez et réessayez.", 409)

        items = {
            item.record_id: item
            for item in session.query(RotationItem).filter(RotationItem.rotation_id == rotation_id)
        }
        records = (
            session.query(Record)
            .filter(Record.account_id == g.account_id, Record.id.in_(items))
            .all()
        )
        for record in records:
            item = items[record.id]
            record.ciphertext = item.ciphertext
            record.iv = item.iv
            record.version += 1
            record.updated_at = _now()

        account = session.get(Account, g.account_id)
        if account is None:
            raise ApiError("not_found", "Compte introuvable.", 404)
        version = account.session_version + 1
        account.record_key = rotation.record_key
        account.session_version = version

        session.query(RotationItem).filter(RotationItem.rotation_id == rotation_id).delete()
        session.delete(rotation)
        session.commit()
    except BaseException:
        session.rollback()
        raise

    return jsonify(
        {
            "data": {
                "token": issue_token(g.account_id, version),
                "account_id": g.account_id,
            }
        }
    )


@bp.get("/me")
@require_auth
def me():
    account = get_db().query(Account).filter(Account.id == g.account_id).first()
    if account is None:
        raise ApiError("not_found", "Compte introuvable.", 404)
    return jsonify(
        {
            "data": {
                "id": account.id,
                "phone": account.phone,
                "created_at": account.created_at.isoformat(),
            }
        }
    )


@bp.delete("/account")
@require_auth
def delete_account():
    """Erase the authenticated account and all of its data (NFR-06).

    Every account-owned row is purged, including the audit history. A single
    anonymous "account_deleted" entry is kept without any link to the purged
    rows, as described in docs/COMPLIANCE.md section 3.2.
    """
    _limit("delete_account", 3, 3600)
    session = get_db()
    try:
        session.query(RotationItem).filter(
            RotationItem.rotation_id.in_(
                session.query(Rotation.id).filter(Rotation.account_id == g.account_id)
            )
        ).delete(synchronize_session=False)
        session.query(Rotation).filter(Rotation.account_id == g.account_id).delete(
            synchronize_session=False
        )
        session.query(Record).filter(Record.account_id == g.account_id).delete(
            synchronize_session=False
        )
        session.query(Audit).filter(Audit.account_id == g.account_id).delete(
            synchronize_session=False
        )
        session.query(Share).filter(Share.account_id == g.account_id).delete(
            synchronize_session=False
        )
        session.add(
            Audit(
                event="account_deleted",
                account_id=None,
                share_id=None,
                ip=client_ip(),
                user_agent=request.user_agent.string or None,
                created_at=_now(),
            )
        )
        session.query(Account).filter(Account.id == g.account_id).delete(synchronize_session=False)
        session.commit()
    except BaseException:
        session.rollback()
        raise
    return jsonify({"data": {"deleted": True}})
