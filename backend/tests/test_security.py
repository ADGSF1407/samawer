"""Transport and client-IP hardening tests."""

from tests.conftest import PHONE


def _login(client, forwarded: str | None = None, phone: str = PHONE):
    headers = {}
    if forwarded is not None:
        headers["X-Forwarded-For"] = forwarded
    return client.post(
        "/api/auth/login",
        json={"phone": phone, "auth_key": "auth-key-1"},
        headers=headers,
        environ_overrides={"REMOTE_ADDR": "10.0.0.1"},
    )


def test_hsts_is_disabled_by_default(client) -> None:
    response = client.get("/health")
    assert "Strict-Transport-Security" not in response.headers


def test_hsts_can_be_enabled_by_config(app, client) -> None:
    app.config["HSTS_SECONDS"] = 31_536_000
    response = client.get("/health")
    assert response.headers["Strict-Transport-Security"] == ("max-age=31536000; includeSubDomains")


def test_forwarded_for_is_ignored_without_trusted_proxy(client) -> None:
    for index in range(10):
        assert _login(client, f"203.0.113.{index}").status_code == 401
    assert _login(client, "203.0.113.99").status_code == 429


def test_forwarded_for_is_used_for_trusted_proxies(app, client) -> None:
    app.config["TRUSTED_PROXIES"] = ("10.0.0.1",)

    for index in range(12):
        phone = f"+2217700001{index:02d}"
        assert _login(client, f"203.0.113.{index}", phone=phone).status_code == 401

    for _ in range(10):
        assert _login(client, "198.51.100.7").status_code == 401
    assert _login(client, "198.51.100.7").status_code == 429
