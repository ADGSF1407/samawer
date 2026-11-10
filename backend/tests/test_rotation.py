"""Record-key rotation tests."""

from tests.conftest import PHONE, register_payload


def _payload(**overrides):
    payload = register_payload()
    payload.update(overrides)
    return payload


def _register(client, **overrides):
    response = client.post("/api/auth/register", json=_payload(**overrides))
    assert response.status_code == 201
    token = response.get_json()["data"]["token"]
    return {"Authorization": f"Bearer {token}"}


def _create(client, headers, ciphertext="old"):
    response = client.post(
        "/api/records",
        headers=headers,
        json={"type": "allergy", "ciphertext": ciphertext, "iv": "iv-old"},
    )
    assert response.status_code == 201
    return response.get_json()["data"]["id"]


def _records(client, headers):
    response = client.get("/api/records", headers=headers)
    assert response.status_code == 200
    return response.get_json()["data"]


def _prepare(client, headers, record_key="record-key-2"):
    response = client.post(
        "/api/auth/rotate/prepare",
        headers=headers,
        json={"record_key": record_key},
    )
    assert response.status_code == 201
    return response.get_json()["data"]["rotation_id"]


def _chunk(client, headers, rotation_id, records):
    return client.post(
        "/api/auth/rotate/chunk",
        headers=headers,
        json={"rotation_id": rotation_id, "records": records},
    )


def _finalize(client, headers, rotation_id):
    return client.post(
        "/api/auth/rotate/finalize",
        headers=headers,
        json={"rotation_id": rotation_id},
    )


def _rotate(client, headers, record_key="record-key-2", records=None):
    rotation_id = _prepare(client, headers, record_key)
    response = _chunk(client, headers, rotation_id, records or [])
    assert response.status_code == 200
    return _finalize(client, headers, rotation_id)


def test_rotation_endpoints_require_auth(client) -> None:
    assert client.post("/api/auth/rotate/prepare", json={"record_key": "x"}).status_code == 401
    assert (
        client.post("/api/auth/rotate/chunk", json={"rotation_id": "x", "records": []}).status_code
        == 401
    )
    assert client.post("/api/auth/rotate/finalize", json={"rotation_id": "x"}).status_code == 401


def test_register_and_login_expose_record_key(client) -> None:
    headers = _register(client, record_key="record-key-1")
    assert client.get("/api/auth/me", headers=headers).status_code == 200

    login = client.post("/api/auth/login", json={"phone": PHONE, "auth_key": "auth-key-1"})
    assert login.status_code == 200
    assert login.get_json()["data"]["record_key"] == "record-key-1"


def test_login_without_record_key_returns_null(client) -> None:
    client.post("/api/auth/register", json=register_payload())
    login = client.post("/api/auth/login", json={"phone": PHONE, "auth_key": "auth-key-1"})
    assert login.get_json()["data"]["record_key"] is None


def test_chunked_rotation_reencrypts_records_and_rotates_sessions(client) -> None:
    headers = _register(client, record_key="record-key-1")
    first = _create(client, headers, ciphertext="old-1")
    second = _create(client, headers, ciphertext="old-2")
    third = _create(client, headers, ciphertext="old-3")

    rotation_id = _prepare(client, headers, "record-key-2")
    chunk = _chunk(
        client,
        headers,
        rotation_id,
        [
            {"id": first, "ciphertext": "new-1", "iv": "iv-new-1"},
            {"id": second, "ciphertext": "new-2", "iv": "iv-new-2"},
        ],
    )
    assert chunk.status_code == 200
    assert chunk.get_json()["data"]["staged"] == 2

    chunk = _chunk(
        client,
        headers,
        rotation_id,
        [{"id": third, "ciphertext": "new-3", "iv": "iv-new-3"}],
    )
    assert chunk.get_json()["data"]["staged"] == 3

    response = _finalize(client, headers, rotation_id)
    assert response.status_code == 200
    new_token = response.get_json()["data"]["token"]
    assert new_token

    assert client.get("/api/auth/me", headers=headers).status_code == 401
    new_headers = {"Authorization": f"Bearer {new_token}"}
    assert client.get("/api/auth/me", headers=new_headers).status_code == 200

    rows = {row["id"]: row for row in _records(client, new_headers)}
    assert rows[first]["ciphertext"] == "new-1"
    assert rows[second]["ciphertext"] == "new-2"
    assert rows[third]["ciphertext"] == "new-3"
    assert {row["version"] for row in rows.values()} == {2}

    login = client.post("/api/auth/login", json={"phone": PHONE, "auth_key": "auth-key-1"})
    assert login.get_json()["data"]["record_key"] == "record-key-2"


def test_rotation_is_resumable_after_a_stale_finalize(client) -> None:
    headers = _register(client, record_key="record-key-1")
    first = _create(client, headers)
    second = _create(client, headers, ciphertext="second")

    rotation_id = _prepare(client, headers)
    assert (
        _chunk(
            client,
            headers,
            rotation_id,
            [{"id": first, "ciphertext": "new", "iv": "iv-new"}],
        ).status_code
        == 200
    )

    stale = _finalize(client, headers, rotation_id)
    assert stale.status_code == 409
    assert stale.get_json()["error"]["code"] == "conflict"

    login = client.post("/api/auth/login", json={"phone": PHONE, "auth_key": "auth-key-1"})
    assert login.get_json()["data"]["record_key"] == "record-key-1"
    assert {row["ciphertext"] for row in _records(client, headers)} == {"old", "second"}

    assert (
        _chunk(
            client,
            headers,
            rotation_id,
            [{"id": second, "ciphertext": "new-2", "iv": "iv-new-2"}],
        ).status_code
        == 200
    )
    assert _finalize(client, headers, rotation_id).status_code == 200


def test_rotation_rejects_deleted_and_replaced_record_sets(client) -> None:
    headers = _register(client)
    first = _create(client, headers)
    rotation_id = _prepare(client, headers)
    assert (
        _chunk(
            client,
            headers,
            rotation_id,
            [{"id": first, "ciphertext": "new", "iv": "iv-new"}],
        ).status_code
        == 200
    )

    assert client.delete(f"/api/records/{first}", headers=headers).status_code == 204
    replacement = _create(client, headers, ciphertext="replacement")

    assert _finalize(client, headers, rotation_id).status_code == 409
    assert {row["id"] for row in _records(client, headers)} == {replacement}


def test_rotation_chunk_rejects_unknown_records(client) -> None:
    headers = _register(client)
    _create(client, headers)
    rotation_id = _prepare(client, headers)
    response = _chunk(
        client,
        headers,
        rotation_id,
        [{"id": "missing", "ciphertext": "new", "iv": "iv-new"}],
    )
    assert response.status_code == 409


def test_rotation_chunk_rejects_duplicate_ids(client) -> None:
    headers = _register(client)
    record_id = _create(client, headers)
    rotation_id = _prepare(client, headers)
    response = _chunk(
        client,
        headers,
        rotation_id,
        [
            {"id": record_id, "ciphertext": "a", "iv": "b"},
            {"id": record_id, "ciphertext": "c", "iv": "d"},
        ],
    )
    assert response.status_code == 400
    assert response.get_json()["error"]["code"] == "invalid_payload"


def test_rotation_chunk_rejects_invalid_and_oversized_payloads(client) -> None:
    headers = _register(client)
    rotation_id = _prepare(client, headers)
    assert _chunk(client, headers, rotation_id, "nope").status_code == 400
    assert _chunk(client, headers, rotation_id, [{"id": "x"}]).status_code == 400
    too_many = [{"id": f"id-{index}", "ciphertext": "a", "iv": "b"} for index in range(201)]
    assert _chunk(client, headers, rotation_id, too_many).status_code == 413


def test_prepare_replaces_the_previous_rotation(client) -> None:
    headers = _register(client)
    record_id = _create(client, headers)
    old_rotation = _prepare(client, headers, "record-key-old")
    new_rotation = _prepare(client, headers, "record-key-new")

    assert (
        _chunk(
            client,
            headers,
            old_rotation,
            [{"id": record_id, "ciphertext": "old-new", "iv": "iv-old-new"}],
        ).status_code
        == 404
    )
    assert (
        _chunk(
            client,
            headers,
            new_rotation,
            [{"id": record_id, "ciphertext": "new", "iv": "iv-new"}],
        ).status_code
        == 200
    )
    assert _finalize(client, headers, new_rotation).status_code == 200


def test_empty_rotation_still_rotates_the_record_key(client) -> None:
    headers = _register(client, record_key="record-key-1")
    response = _rotate(client, headers, record_key="record-key-2", records=[])
    assert response.status_code == 200
    login = client.post("/api/auth/login", json={"phone": PHONE, "auth_key": "auth-key-1"})
    assert login.get_json()["data"]["record_key"] == "record-key-2"


def test_finalize_unknown_rotation_is_404(client) -> None:
    headers = _register(client)
    assert _finalize(client, headers, "unknown").status_code == 404


def test_recovery_preserves_the_current_record_key(client) -> None:
    _register(client, record_key="record-key-1")
    response = client.post(
        "/api/auth/recover",
        json={
            "phone": PHONE,
            "recovery_hash": "recovery-hash-1",
            "auth_salt": "new-auth-salt",
            "auth_key": "new-auth-key",
            "kdf_salt": "new-kdf-salt",
            "wrapped_dek": "new-wrapped",
            "recovery_wrapped_dek": "new-recovery-wrapped",
            "new_recovery_hash": "new-recovery-hash",
        },
    )
    assert response.status_code == 200
    token = response.get_json()["data"]["token"]
    new_headers = {"Authorization": f"Bearer {token}"}
    assert client.get("/api/auth/me", headers=new_headers).status_code == 200

    login = client.post("/api/auth/login", json={"phone": PHONE, "auth_key": "new-auth-key"})
    assert login.get_json()["data"]["record_key"] == "record-key-1"


def test_recovery_can_replace_the_record_key(client) -> None:
    _register(client, record_key="record-key-1")
    response = client.post(
        "/api/auth/recover",
        json={
            "phone": PHONE,
            "recovery_hash": "recovery-hash-1",
            "auth_salt": "new-auth-salt",
            "auth_key": "new-auth-key",
            "kdf_salt": "new-kdf-salt",
            "wrapped_dek": "new-wrapped",
            "record_key": "record-key-2",
            "recovery_wrapped_dek": "new-recovery-wrapped",
            "new_recovery_hash": "new-recovery-hash",
        },
    )
    assert response.status_code == 200
    login = client.post("/api/auth/login", json={"phone": PHONE, "auth_key": "new-auth-key"})
    assert login.get_json()["data"]["record_key"] == "record-key-2"
