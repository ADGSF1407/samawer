"""Authentication and account bootstrap."""

from __future__ import annotations

import hmac
from datetime import datetime, timezone

from flask import Blueprint, g, jsonify, request

from samawer.db import get_db
from samawer.security import (
    ApiError,
    check_rate_limit,
    client_ip,
    hash_auth_key,
    issue_token,
    new_id,
    normalize_phone,
    require_auth,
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


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _require_string(payload: dict, field: str, max_length: int = 20_000) -> str:
    value = payload.get(field)
    if not isinstance(value, str) or not value.strip():
        raise ApiError("invalid_payload", f"Champ requis : {field}.", 400)
    if len(value) > max_length:
        raise ApiError("invalid_payload", f"Champ trop long : {field}.", 400)
    return value.strip()


def _limit(scope: str, limit: int, window: int) -> None:
    check_rate_limit(f"{scope}:{client_ip()}", limit, window)


def _invalid_recovery() -> ApiError:
    return ApiError("invalid_recovery", "Téléphone ou phrase de récupération incorrects.", 401)


@bp.post("/register")
def register():
    _limit("register", 10, 3600)
    payload = request.get_json(silent=True) or {}
    phone = normalize_phone(payload.get("phone"))
    values = {field: _require_string(payload, field) for field in _REQUIRED_FIELDS}
    record_key = _optional_string(payload, "record_key")

    connection = get_db()
    if connection.execute("SELECT 1 FROM accounts WHERE phone = ?", (phone,)).fetchone():
        raise ApiError("phone_taken", "Ce numéro est déjà enregistré.", 409)

    account_id = new_id()
    connection.execute(
        """
        INSERT INTO accounts (
            id, phone, auth_salt, auth_hash, kdf_salt,
            wrapped_dek, record_key, recovery_wrapped_dek, recovery_hash, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            account_id,
            phone,
            values["auth_salt"],
            hash_auth_key(values["auth_key"], values["auth_salt"]),
            values["kdf_salt"],
            values["wrapped_dek"],
            record_key,
            values["recovery_wrapped_dek"],
            values["recovery_hash"],
            _now(),
        ),
    )
    connection.commit()
    return jsonify({"data": {"token": issue_token(account_id), "account_id": account_id}}), 201


@bp.get("/salts")
def salts():
    _limit("salts", 60, 60)
    phone = normalize_phone(request.args.get("phone"))
    row = (
        get_db()
        .execute("SELECT auth_salt, kdf_salt FROM accounts WHERE phone = ?", (phone,))
        .fetchone()
    )
    if row is None:
        raise ApiError("not_found", "Aucun compte pour ce numéro.", 404)
    return jsonify({"data": {"auth_salt": row["auth_salt"], "kdf_salt": row["kdf_salt"]}})


@bp.post("/login")
def login():
    _limit("login", 10, 60)
    payload = request.get_json(silent=True) or {}
    phone = normalize_phone(payload.get("phone"))
    auth_key = _require_string(payload, "auth_key")

    row = (
        get_db()
        .execute(
            """
        SELECT id, auth_salt, auth_hash, kdf_salt, wrapped_dek, record_key, session_version
        FROM accounts WHERE phone = ?
        """,
            (phone,),
        )
        .fetchone()
    )
    if row is None or not verify_auth_key(auth_key, row["auth_salt"], row["auth_hash"]):
        raise ApiError("invalid_credentials", "Numéro ou code incorrect.", 401)

    return jsonify(
        {
            "data": {
                "token": issue_token(row["id"], row["session_version"]),
                "account_id": row["id"],
                "wrapped_dek": row["wrapped_dek"],
                "record_key": row["record_key"],
                "kdf_salt": row["kdf_salt"],
            }
        }
    )


@bp.post("/recover/prepare")
def recover_prepare():
    _limit("recover", 10, 900)
    payload = request.get_json(silent=True) or {}
    phone = normalize_phone(payload.get("phone"))
    verifier = _require_string(payload, "recovery_hash", 200)

    row = (
        get_db()
        .execute(
            """
            SELECT kdf_salt, recovery_wrapped_dek, record_key, recovery_hash
            FROM accounts WHERE phone = ?
            """,
            (phone,),
        )
        .fetchone()
    )
    if row is None or not row["recovery_hash"]:
        raise _invalid_recovery()
    if not hmac.compare_digest(row["recovery_hash"], verifier):
        raise _invalid_recovery()
    return jsonify(
        {
            "data": {
                "kdf_salt": row["kdf_salt"],
                "recovery_wrapped_dek": row["recovery_wrapped_dek"],
                "record_key": row["record_key"],
            }
        }
    )


@bp.post("/recover")
def recover():
    _limit("recover", 10, 900)
    payload = request.get_json(silent=True) or {}
    phone = normalize_phone(payload.get("phone"))
    current = _require_string(payload, "recovery_hash", 200)
    values = {field: _require_string(payload, field) for field in _RESET_FIELDS}
    record_key = _optional_string(payload, "record_key")

    connection = get_db()
    row = connection.execute(
        "SELECT id, recovery_hash, session_version, record_key FROM accounts WHERE phone = ?",
        (phone,),
    ).fetchone()
    if row is None or not row["recovery_hash"]:
        raise _invalid_recovery()
    if not hmac.compare_digest(row["recovery_hash"], current):
        raise _invalid_recovery()

    version = row["session_version"] + 1
    updated = connection.execute(
        """
        UPDATE accounts SET
            auth_salt = ?, auth_hash = ?, kdf_salt = ?, wrapped_dek = ?,
            record_key = ?, recovery_wrapped_dek = ?, recovery_hash = ?,
            session_version = ?
        WHERE id = ? AND recovery_hash = ?
        """,
        (
            values["auth_salt"],
            hash_auth_key(values["auth_key"], values["auth_salt"]),
            values["kdf_salt"],
            values["wrapped_dek"],
            record_key if record_key is not None else row["record_key"],
            values["recovery_wrapped_dek"],
            values["new_recovery_hash"],
            version,
            row["id"],
            current,
        ),
    )
    if updated.rowcount != 1:
        raise _invalid_recovery()
    connection.commit()
    return jsonify({"data": {"token": issue_token(row["id"], version), "account_id": row["id"]}})


@bp.post("/pin")
@require_auth
def change_pin():
    _limit("pin", 10, 3600)
    payload = request.get_json(silent=True) or {}
    values = {field: _require_string(payload, field) for field in _PIN_FIELDS}

    connection = get_db()
    row = connection.execute(
        "SELECT session_version FROM accounts WHERE id = ?", (g.account_id,)
    ).fetchone()
    if row is None:
        raise ApiError("not_found", "Compte introuvable.", 404)

    version = row["session_version"] + 1
    connection.execute(
        """
        UPDATE accounts SET auth_salt = ?, auth_hash = ?, wrapped_dek = ?, session_version = ?
        WHERE id = ?
        """,
        (
            values["auth_salt"],
            hash_auth_key(values["auth_key"], values["auth_salt"]),
            values["wrapped_dek"],
            version,
            g.account_id,
        ),
    )
    connection.commit()
    return jsonify(
        {
            "data": {
                "token": issue_token(g.account_id, version),
                "account_id": g.account_id,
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


def _rotation(connection, rotation_id: str):
    row = connection.execute(
        "SELECT id, record_key FROM rotations WHERE id = ? AND account_id = ?",
        (rotation_id, g.account_id),
    ).fetchone()
    if row is None:
        raise ApiError("not_found", "Rotation introuvable ou expirée.", 404)
    return row


@bp.post("/rotate/prepare")
@require_auth
def rotate_prepare():
    _limit("rotate", 10, 3600)
    payload = request.get_json(silent=True) or {}
    record_key = _require_string(payload, "record_key")

    connection = get_db()
    connection.execute("DELETE FROM rotations WHERE account_id = ?", (g.account_id,))
    rotation_id = new_id()
    connection.execute(
        "INSERT INTO rotations (id, account_id, record_key, created_at) VALUES (?, ?, ?, ?)",
        (rotation_id, g.account_id, record_key, _now()),
    )
    connection.commit()
    return jsonify({"data": {"rotation_id": rotation_id}}), 201


@bp.post("/rotate/chunk")
@require_auth
def rotate_chunk():
    payload = request.get_json(silent=True) or {}
    rotation_id = _require_string(payload, "rotation_id", 200)
    rows = _rotation_items(payload)

    connection = get_db()
    _rotation(connection, rotation_id)
    if rows:
        ids = [row[0] for row in rows]
        placeholders = ", ".join("?" for _ in ids)
        existing = {
            row["id"]
            for row in connection.execute(
                f"SELECT id FROM records WHERE account_id = ? AND id IN ({placeholders})",
                (g.account_id, *ids),
            )
        }
        if existing != set(ids):
            raise ApiError("conflict", "Le dossier a changé. Rechargez et réessayez.", 409)
        for record_id, ciphertext, iv in rows:
            connection.execute(
                """
                INSERT INTO rotation_items (rotation_id, record_id, ciphertext, iv)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(rotation_id, record_id) DO UPDATE SET
                    ciphertext = excluded.ciphertext,
                    iv = excluded.iv
                """,
                (rotation_id, record_id, ciphertext, iv),
            )
        connection.commit()

    staged = connection.execute(
        "SELECT COUNT(*) AS n FROM rotation_items WHERE rotation_id = ?",
        (rotation_id,),
    ).fetchone()["n"]
    return jsonify({"data": {"staged": staged}})


@bp.post("/rotate/finalize")
@require_auth
def rotate_finalize():
    payload = request.get_json(silent=True) or {}
    rotation_id = _require_string(payload, "rotation_id", 200)

    connection = get_db()
    connection.execute("BEGIN IMMEDIATE")
    try:
        rotation = _rotation(connection, rotation_id)
        current = connection.execute(
            "SELECT COUNT(*) AS n FROM records WHERE account_id = ?",
            (g.account_id,),
        ).fetchone()["n"]
        staged = connection.execute(
            "SELECT COUNT(*) AS n FROM rotation_items WHERE rotation_id = ?",
            (rotation_id,),
        ).fetchone()["n"]
        if current != staged:
            raise ApiError("conflict", "Le dossier a changé. Rechargez et réessayez.", 409)
        missing = connection.execute(
            """
            SELECT 1 FROM rotation_items item
            LEFT JOIN records record
                ON record.id = item.record_id AND record.account_id = ?
            WHERE item.rotation_id = ? AND record.id IS NULL
            LIMIT 1
            """,
            (g.account_id, rotation_id),
        ).fetchone()
        if missing is not None:
            raise ApiError("conflict", "Le dossier a changé. Rechargez et réessayez.", 409)

        connection.execute(
            """
            UPDATE records SET
                ciphertext = (
                    SELECT item.ciphertext FROM rotation_items item
                    WHERE item.rotation_id = ? AND item.record_id = records.id
                ),
                iv = (
                    SELECT item.iv FROM rotation_items item
                    WHERE item.rotation_id = ? AND item.record_id = records.id
                ),
                version = version + 1,
                updated_at = ?
            WHERE account_id = ?
                AND id IN (SELECT record_id FROM rotation_items WHERE rotation_id = ?)
            """,
            (rotation_id, rotation_id, _now(), g.account_id, rotation_id),
        )
        version = (
            connection.execute(
                "SELECT session_version FROM accounts WHERE id = ?", (g.account_id,)
            ).fetchone()["session_version"]
            + 1
        )
        connection.execute(
            "UPDATE accounts SET record_key = ?, session_version = ? WHERE id = ?",
            (rotation["record_key"], version, g.account_id),
        )
        connection.execute("DELETE FROM rotations WHERE id = ?", (rotation_id,))
        connection.commit()
    except BaseException:
        connection.rollback()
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
    row = (
        get_db()
        .execute("SELECT id, phone, created_at FROM accounts WHERE id = ?", (g.account_id,))
        .fetchone()
    )
    if row is None:
        raise ApiError("not_found", "Compte introuvable.", 404)
    return jsonify({"data": dict(row)})
