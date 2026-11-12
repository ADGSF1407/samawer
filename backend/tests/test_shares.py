"""Share lifecycle and public consumption tests."""

from datetime import datetime, timedelta, timezone

from sqlalchemy import text

from samawer.db import get_db
from tests.conftest import register_payload


def _share(client, headers, **overrides):
    payload = {
        "ciphertext": "encrypted-snapshot",
        "iv": "iv-1",
        "label": "Urgence",
        "expires_in": 900,
    }
    payload.update(overrides)
    return client.post("/api/shares", headers=headers, json=payload)


def test_create_and_list_share(client, account) -> None:
    created = _share(client, account["headers"])
    assert created.status_code == 201
    data = created.get_json()["data"]
    assert data["token"]
    assert data["label"] == "Urgence"

    listed = client.get("/api/shares", headers=account["headers"])
    assert listed.status_code == 200
    items = listed.get_json()["data"]
    assert len(items) == 1
    assert "token" not in items[0]


def test_public_read_returns_ciphertext(client, account) -> None:
    token = _share(client, account["headers"]).get_json()["data"]["token"]
    response = client.get(f"/api/public/shares/{token}")
    assert response.status_code == 200
    data = response.get_json()["data"]
    assert data["ciphertext"] == "encrypted-snapshot"
    assert data["iv"] == "iv-1"


def test_public_read_unknown_token(client) -> None:
    assert client.get("/api/public/shares/nope").status_code == 404


def test_revoke_share(client, account) -> None:
    data = _share(client, account["headers"]).get_json()["data"]
    revoked = client.delete(f"/api/shares/{data['id']}", headers=account["headers"])
    assert revoked.status_code == 204
    response = client.get(f"/api/public/shares/{data['token']}")
    assert response.status_code == 410
    assert response.get_json()["error"]["code"] == "revoked"


def test_revoke_missing_share(client, account) -> None:
    assert client.delete("/api/shares/nope", headers=account["headers"]).status_code == 404


def test_expired_share_is_gone(client, app, account) -> None:
    token = _share(client, account["headers"]).get_json()["data"]["token"]
    with app.app_context():
        past = (datetime.now(timezone.utc) - timedelta(minutes=1)).strftime(
            "%Y-%m-%d %H:%M:%S.%f"
        )
        session = get_db()
        session.execute(text("UPDATE shares SET expires_at = :past"), {"past": past})
        session.commit()
    response = client.get(f"/api/public/shares/{token}")
    assert response.status_code == 410
    assert response.get_json()["error"]["code"] == "expired"


def test_invalid_ttl(client, account) -> None:
    assert _share(client, account["headers"], expires_in=123).status_code == 400


def test_missing_ciphertext(client, account) -> None:
    response = client.post(
        "/api/shares",
        headers=account["headers"],
        json={"iv": "x", "label": "y", "expires_in": 900},
    )
    assert response.status_code == 400


def test_label_too_long(client, account) -> None:
    assert _share(client, account["headers"], label="a" * 81).status_code == 400


def test_payload_too_large(client, account) -> None:
    assert _share(client, account["headers"], ciphertext="a" * 1_000_001).status_code == 413


def test_share_requires_auth(client) -> None:
    assert client.post("/api/shares", json={}).status_code == 401
    assert client.get("/api/shares").status_code == 401


def test_cannot_revoke_another_account_share(client, account) -> None:
    other = client.post(
        "/api/auth/register",
        json=register_payload(phone="+221790000000", auth_key="other-key"),
    )
    other_headers = {"Authorization": f"Bearer {other.get_json()['data']['token']}"}
    share_id = _share(client, other_headers).get_json()["data"]["id"]
    assert client.delete(f"/api/shares/{share_id}", headers=account["headers"]).status_code == 404
