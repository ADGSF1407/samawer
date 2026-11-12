"""Per-account rate limiting tests (distributed brute force)."""

from tests.conftest import PHONE, register_payload


def _login(client, auth_key: str = "wrong", ip: str = "10.0.0.1", phone: str = PHONE):
    return client.post(
        "/api/auth/login",
        json={"phone": phone, "auth_key": auth_key},
        environ_overrides={"REMOTE_ADDR": ip},
    )


def test_login_failures_are_limited_per_account_across_ips(client) -> None:
    client.post("/api/auth/register", json=register_payload())

    for index in range(10):
        assert _login(client, ip=f"10.0.1.{index}").status_code == 401

    blocked = _login(client, ip="10.0.1.99")
    assert blocked.status_code == 429
    assert blocked.get_json()["error"]["code"] == "rate_limited"
    assert blocked.headers["Retry-After"]


def test_login_success_resets_per_account_failure_budget(client) -> None:
    client.post("/api/auth/register", json=register_payload())

    for index in range(5):
        assert _login(client, ip=f"10.0.2.{index}").status_code == 401

    assert _login(client, auth_key="auth-key-1", ip="10.0.2.99").status_code == 200

    for index in range(10):
        assert _login(client, ip=f"10.0.3.{index}").status_code == 401

    assert _login(client, ip="10.0.3.99").status_code == 429


def test_recover_is_limited_per_account_across_ips(client) -> None:
    client.post("/api/auth/register", json=register_payload())

    for index in range(10):
        response = client.post(
            "/api/auth/recover/prepare",
            json={"phone": PHONE, "recovery_hash": "wrong"},
            environ_overrides={"REMOTE_ADDR": f"10.0.4.{index}"},
        )
        assert response.status_code == 401

    blocked = client.post(
        "/api/auth/recover/prepare",
        json={"phone": PHONE, "recovery_hash": "wrong"},
        environ_overrides={"REMOTE_ADDR": "10.0.4.99"},
    )
    assert blocked.status_code == 429
    assert blocked.get_json()["error"]["code"] == "rate_limited"


def test_rotate_prepare_is_limited_per_account(client, account) -> None:
    for index in range(10):
        response = client.post(
            "/api/auth/rotate/prepare",
            json={"record_key": "record-key"},
            headers=account["headers"],
            environ_overrides={"REMOTE_ADDR": f"10.0.5.{index}"},
        )
        assert response.status_code == 201

    blocked = client.post(
        "/api/auth/rotate/prepare",
        json={"record_key": "record-key"},
        headers=account["headers"],
        environ_overrides={"REMOTE_ADDR": "10.0.5.99"},
    )
    assert blocked.status_code == 429
    assert blocked.get_json()["error"]["code"] == "rate_limited"


def test_pin_is_limited_per_account(client, account) -> None:
    payload = {"auth_salt": "new-salt", "auth_key": "new-key", "wrapped_dek": "new-wrapped"}
    token = account["token"]

    for index in range(10):
        response = client.post(
            "/api/auth/pin",
            json=payload,
            headers={"Authorization": f"Bearer {token}"},
            environ_overrides={"REMOTE_ADDR": f"10.0.6.{index}"},
        )
        assert response.status_code == 200
        token = response.get_json()["data"]["token"]

    blocked = client.post(
        "/api/auth/pin",
        json=payload,
        headers={"Authorization": f"Bearer {token}"},
        environ_overrides={"REMOTE_ADDR": "10.0.6.99"},
    )
    assert blocked.status_code == 429
    assert blocked.get_json()["error"]["code"] == "rate_limited"
