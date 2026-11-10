"""Shared fixtures for API tests."""

import pytest

from samawer.app import create_app

PHONE = "+221770000000"


def register_payload(phone: str = PHONE, auth_key: str = "auth-key-1") -> dict:
    return {
        "phone": phone,
        "auth_salt": "auth-salt-1",
        "auth_key": auth_key,
        "kdf_salt": "kdf-salt-1",
        "wrapped_dek": "wrapped-dek-1",
        "recovery_wrapped_dek": "recovery-wrapped-1",
        "recovery_hash": "recovery-hash-1",
    }


@pytest.fixture()
def app(tmp_path):
    return create_app(
        {
            "TESTING": True,
            "DATABASE": str(tmp_path / "test.db"),
            "SECRET_KEY": "test-secret",
        }
    )


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def account(client):
    response = client.post("/api/auth/register", json=register_payload())
    token = response.get_json()["data"]["token"]
    return {
        "token": token,
        "headers": {"Authorization": f"Bearer {token}"},
        "phone": PHONE,
    }
