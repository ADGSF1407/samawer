"""PIN rotation tests."""

from tests.conftest import PHONE, register_payload


def test_change_pin_requires_auth(client) -> None:
    response = client.post(
        "/api/auth/pin",
        json={"auth_salt": "new-salt", "auth_key": "new-key", "wrapped_dek": "new-wrapped"},
    )
    assert response.status_code == 401


def test_change_pin_rotates_credentials_and_sessions(client, account) -> None:
    response = client.post(
        "/api/auth/pin",
        json={"auth_salt": "new-salt", "auth_key": "new-key", "wrapped_dek": "new-wrapped"},
        headers=account["headers"],
    )
    assert response.status_code == 200
    new_token = response.get_json()["data"]["token"]
    assert new_token

    assert client.get("/api/auth/me", headers=account["headers"]).status_code == 401
    assert (
        client.get("/api/auth/me", headers={"Authorization": f"Bearer {new_token}"}).status_code
        == 200
    )

    old_login = client.post("/api/auth/login", json={"phone": PHONE, "auth_key": "auth-key-1"})
    assert old_login.status_code == 401

    new_login = client.post("/api/auth/login", json={"phone": PHONE, "auth_key": "new-key"})
    assert new_login.status_code == 200
    data = new_login.get_json()["data"]
    assert data["wrapped_dek"] == "new-wrapped"
    assert data["kdf_salt"] == "kdf-salt-1"


def test_change_pin_keeps_recovery_phrase_valid(client, account) -> None:
    client.post(
        "/api/auth/pin",
        json={"auth_salt": "new-salt", "auth_key": "new-key", "wrapped_dek": "new-wrapped"},
        headers=account["headers"],
    )
    response = client.post(
        "/api/auth/recover/prepare",
        json={"phone": PHONE, "recovery_hash": "recovery-hash-1"},
    )
    assert response.status_code == 200
    assert response.get_json()["data"]["recovery_wrapped_dek"] == "recovery-wrapped-1"


def test_change_pin_missing_field(client, account) -> None:
    response = client.post(
        "/api/auth/pin",
        json={"auth_salt": "new-salt", "auth_key": "new-key"},
        headers=account["headers"],
    )
    assert response.status_code == 400
    assert response.get_json()["error"]["code"] == "invalid_payload"


def test_change_pin_does_not_touch_other_accounts(client, account) -> None:
    client.post(
        "/api/auth/pin",
        json={"auth_salt": "new-salt", "auth_key": "new-key", "wrapped_dek": "new-wrapped"},
        headers=account["headers"],
    )
    other = register_payload(phone="+221770000001", auth_key="other-key")
    other["auth_salt"] = "other-salt"
    assert client.post("/api/auth/register", json=other).status_code == 201
    assert (
        client.post(
            "/api/auth/login", json={"phone": "+221770000001", "auth_key": "other-key"}
        ).status_code
        == 200
    )
