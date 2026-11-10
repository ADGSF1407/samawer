"""Audit trail tests."""

from tests.conftest import register_payload


def _share(client, headers):
    response = client.post(
        "/api/shares",
        headers=headers,
        json={
            "ciphertext": "snapshot",
            "iv": "iv",
            "label": "Dossier",
            "expires_in": 900,
        },
    )
    return response.get_json()["data"]


def test_audit_requires_auth(client) -> None:
    assert client.get("/api/audit").status_code == 401


def test_audit_empty(client, account) -> None:
    response = client.get("/api/audit", headers=account["headers"])
    assert response.status_code == 200
    assert response.get_json()["data"] == []


def test_audit_logs_public_view(client, account) -> None:
    token = _share(client, account["headers"])["token"]
    client.get(f"/api/public/shares/{token}")
    response = client.get("/api/audit", headers=account["headers"])
    events = response.get_json()["data"]
    assert len(events) == 1
    assert events[0]["event"] == "view"
    assert events[0]["label"] == "Dossier"


def test_audit_is_scoped_to_account(client, account) -> None:
    other = client.post(
        "/api/auth/register",
        json=register_payload(phone="+221760000000", auth_key="other-key"),
    )
    other_headers = {"Authorization": f"Bearer {other.get_json()['data']['token']}"}
    token = _share(client, other_headers)["token"]
    client.get(f"/api/public/shares/{token}")

    response = client.get("/api/audit", headers=account["headers"])
    assert response.get_json()["data"] == []
