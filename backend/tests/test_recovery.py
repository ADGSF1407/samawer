"""Account recovery and session invalidation tests."""

from tests.conftest import PHONE, register_payload


def _reset_payload(**overrides) -> dict:
    payload = {
        "phone": PHONE,
        "recovery_hash": "recovery-hash-1",
        "auth_salt": "auth-salt-2",
        "auth_key": "auth-key-2",
        "kdf_salt": "kdf-salt-2",
        "wrapped_dek": "wrapped-dek-2",
        "recovery_wrapped_dek": "recovery-wrapped-2",
        "new_recovery_hash": "recovery-hash-2",
    }
    payload.update(overrides)
    return payload


def test_recover_prepare_returns_wrapping_material(client, account) -> None:
    response = client.post(
        "/api/auth/recover/prepare",
        json={"phone": PHONE, "recovery_hash": "recovery-hash-1"},
    )
    assert response.status_code == 200
    assert response.get_json()["data"] == {
        "kdf_salt": "kdf-salt-1",
        "recovery_wrapped_dek": "recovery-wrapped-1",
        "record_key": None,
    }


def test_recover_prepare_rejects_wrong_phrase(client, account) -> None:
    response = client.post(
        "/api/auth/recover/prepare",
        json={"phone": PHONE, "recovery_hash": "wrong"},
    )
    assert response.status_code == 401
    assert response.get_json()["error"]["code"] == "invalid_recovery"


def test_recover_prepare_unknown_phone_is_indistinguishable(client) -> None:
    response = client.post(
        "/api/auth/recover/prepare",
        json={"phone": "+221700000099", "recovery_hash": "recovery-hash-1"},
    )
    assert response.status_code == 401
    assert response.get_json()["error"]["code"] == "invalid_recovery"


def test_recover_rotates_credentials_and_sessions(client, account) -> None:
    response = client.post("/api/auth/recover", json=_reset_payload())
    assert response.status_code == 200
    token = response.get_json()["data"]["token"]
    assert token

    assert client.get("/api/auth/me", headers=account["headers"]).status_code == 401

    old_login = client.post("/api/auth/login", json={"phone": PHONE, "auth_key": "auth-key-1"})
    assert old_login.status_code == 401

    new_login = client.post("/api/auth/login", json={"phone": PHONE, "auth_key": "auth-key-2"})
    assert new_login.status_code == 200
    assert new_login.get_json()["data"]["wrapped_dek"] == "wrapped-dek-2"

    new_headers = {"Authorization": f"Bearer {new_login.get_json()['data']['token']}"}
    assert client.get("/api/auth/me", headers=new_headers).status_code == 200


def test_recover_rotates_recovery_phrase(client, account) -> None:
    client.post("/api/auth/recover", json=_reset_payload())

    stale = client.post(
        "/api/auth/recover/prepare",
        json={"phone": PHONE, "recovery_hash": "recovery-hash-1"},
    )
    assert stale.status_code == 401

    fresh = client.post(
        "/api/auth/recover/prepare",
        json={"phone": PHONE, "recovery_hash": "recovery-hash-2"},
    )
    assert fresh.status_code == 200


def test_recover_rejects_wrong_phrase(client, account) -> None:
    response = client.post("/api/auth/recover", json=_reset_payload(recovery_hash="wrong"))
    assert response.status_code == 401
    assert response.get_json()["error"]["code"] == "invalid_recovery"


def test_recover_missing_field(client, account) -> None:
    payload = _reset_payload()
    del payload["wrapped_dek"]
    assert client.post("/api/auth/recover", json=payload).status_code == 400


def test_login_is_rate_limited(client) -> None:
    client.post("/api/auth/register", json=register_payload())
    for _ in range(10):
        response = client.post("/api/auth/login", json={"phone": PHONE, "auth_key": "wrong"})
        assert response.status_code == 401
    blocked = client.post("/api/auth/login", json={"phone": PHONE, "auth_key": "wrong"})
    assert blocked.status_code == 429
    assert blocked.get_json()["error"]["code"] == "rate_limited"
    assert blocked.headers["Retry-After"]
