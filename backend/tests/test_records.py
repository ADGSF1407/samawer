"""Encrypted records tests."""

from tests.conftest import PHONE, register_payload


def _create(client, headers, record_type="allergy", ciphertext="abc", iv="def"):
    return client.post(
        "/api/records",
        headers=headers,
        json={"type": record_type, "ciphertext": ciphertext, "iv": iv},
    )


def test_records_require_auth(client) -> None:
    assert client.get("/api/records").status_code == 401
    assert client.post("/api/records", json={}).status_code == 401


def test_create_and_list(client, account) -> None:
    created = _create(client, account["headers"])
    assert created.status_code == 201
    record = created.get_json()["data"]
    assert record["type"] == "allergy"
    assert record["ciphertext"] == "abc"

    listed = client.get("/api/records", headers=account["headers"])
    assert listed.status_code == 200
    assert len(listed.get_json()["data"]) == 1


def test_list_filters_by_type(client, account) -> None:
    _create(client, account["headers"], record_type="allergy")
    _create(client, account["headers"], record_type="medication")
    response = client.get("/api/records?type=medication", headers=account["headers"])
    assert [item["type"] for item in response.get_json()["data"]] == ["medication"]


def test_profile_record_accepted(client, account) -> None:
    response = _create(client, account["headers"], record_type="profile")
    assert response.status_code == 201
    assert response.get_json()["data"]["type"] == "profile"


def test_list_invalid_type(client, account) -> None:
    response = client.get("/api/records?type=bogus", headers=account["headers"])
    assert response.status_code == 400


def test_create_invalid_type(client, account) -> None:
    response = _create(client, account["headers"], record_type="bogus")
    assert response.status_code == 400
    assert response.get_json()["error"]["code"] == "invalid_type"


def test_create_missing_ciphertext(client, account) -> None:
    response = client.post(
        "/api/records",
        headers=account["headers"],
        json={"type": "allergy", "iv": "def"},
    )
    assert response.status_code == 400


def test_update_record(client, account) -> None:
    record_id = _create(client, account["headers"]).get_json()["data"]["id"]
    response = client.put(
        f"/api/records/{record_id}",
        headers=account["headers"],
        json={"type": "condition", "ciphertext": "new", "iv": "iv2"},
    )
    assert response.status_code == 200
    data = response.get_json()["data"]
    assert data["type"] == "condition"
    assert data["ciphertext"] == "new"


def test_delete_record(client, account) -> None:
    record_id = _create(client, account["headers"]).get_json()["data"]["id"]
    assert client.delete(f"/api/records/{record_id}", headers=account["headers"]).status_code == 204
    listed = client.get("/api/records", headers=account["headers"])
    assert listed.get_json()["data"] == []


def test_create_starts_at_version_one(client, account) -> None:
    record = _create(client, account["headers"]).get_json()["data"]
    assert record["version"] == 1


def test_update_advances_the_version(client, account) -> None:
    record = _create(client, account["headers"]).get_json()["data"]
    response = client.put(
        f"/api/records/{record['id']}",
        headers=account["headers"],
        json={"type": "allergy", "ciphertext": "new", "iv": "iv2", "version": 1},
    )
    assert response.status_code == 200
    assert response.get_json()["data"]["version"] == 2


def test_stale_update_is_a_conflict(client, account) -> None:
    record = _create(client, account["headers"]).get_json()["data"]
    first = client.put(
        f"/api/records/{record['id']}",
        headers=account["headers"],
        json={"type": "allergy", "ciphertext": "first", "iv": "iv2", "version": 1},
    )
    assert first.status_code == 200

    stale = client.put(
        f"/api/records/{record['id']}",
        headers=account["headers"],
        json={"type": "allergy", "ciphertext": "stale", "iv": "iv3", "version": 1},
    )
    assert stale.status_code == 409
    assert stale.get_json()["error"]["code"] == "conflict"
    listed = client.get("/api/records", headers=account["headers"]).get_json()["data"]
    assert [row["ciphertext"] for row in listed] == ["first"]


def test_update_rejects_invalid_version(client, account) -> None:
    record = _create(client, account["headers"]).get_json()["data"]
    response = client.put(
        f"/api/records/{record['id']}",
        headers=account["headers"],
        json={"type": "allergy", "ciphertext": "new", "iv": "iv2", "version": -1},
    )
    assert response.status_code == 400


def test_stale_delete_is_a_conflict(client, account) -> None:
    record = _create(client, account["headers"]).get_json()["data"]
    response = client.delete(f"/api/records/{record['id']}?version=99", headers=account["headers"])
    assert response.status_code == 409
    assert client.get("/api/records", headers=account["headers"]).get_json()["data"]


def test_delete_with_matching_version_succeeds(client, account) -> None:
    record = _create(client, account["headers"]).get_json()["data"]
    response = client.delete(f"/api/records/{record['id']}?version=1", headers=account["headers"])
    assert response.status_code == 204


def test_missing_record_is_404(client, account) -> None:
    assert (
        client.put(
            "/api/records/nope",
            headers=account["headers"],
            json={"type": "allergy", "ciphertext": "a", "iv": "b"},
        ).status_code
        == 404
    )
    assert client.delete("/api/records/nope", headers=account["headers"]).status_code == 404


def test_cannot_touch_another_account(client, account) -> None:
    other = client.post(
        "/api/auth/register",
        json=register_payload(phone="+221780000000", auth_key="other-key"),
    )
    other_headers = {"Authorization": f"Bearer {other.get_json()['data']['token']}"}
    record_id = _create(client, other_headers).get_json()["data"]["id"]

    assert (
        client.put(
            f"/api/records/{record_id}",
            headers=account["headers"],
            json={"type": "allergy", "ciphertext": "x", "iv": "y"},
        ).status_code
        == 404
    )
    assert client.delete(f"/api/records/{record_id}", headers=account["headers"]).status_code == 404
    assert PHONE != "+221780000000"
