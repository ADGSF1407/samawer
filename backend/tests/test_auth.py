"""Authentication and account tests."""

from tests.conftest import PHONE, register_payload


def test_health(client) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.get_json() == {"status": "ok"}


def test_register_returns_token(client) -> None:
    response = client.post("/api/auth/register", json=register_payload())
    assert response.status_code == 201
    data = response.get_json()["data"]
    assert data["token"]
    assert data["account_id"]


def test_register_duplicate_phone(client) -> None:
    client.post("/api/auth/register", json=register_payload())
    response = client.post("/api/auth/register", json=register_payload())
    assert response.status_code == 409
    assert response.get_json()["error"]["code"] == "phone_taken"


def test_register_invalid_phone(client) -> None:
    response = client.post("/api/auth/register", json=register_payload(phone="abc"))
    assert response.status_code == 400
    assert response.get_json()["error"]["code"] == "invalid_phone"


def test_register_missing_field(client) -> None:
    payload = register_payload()
    del payload["wrapped_dek"]
    response = client.post("/api/auth/register", json=payload)
    assert response.status_code == 400
    assert response.get_json()["error"]["code"] == "invalid_payload"


def test_salts_returns_kdf_material(client) -> None:
    client.post("/api/auth/register", json=register_payload())
    response = client.get(f"/api/auth/salts?phone={PHONE.replace('+', '%2B')}")
    assert response.status_code == 200
    assert response.get_json()["data"] == {"auth_salt": "auth-salt-1", "kdf_salt": "kdf-salt-1"}


def test_salts_unknown_phone(client) -> None:
    response = client.get("/api/auth/salts?phone=+221700000000")
    assert response.status_code == 404


def test_login_success(client) -> None:
    client.post("/api/auth/register", json=register_payload())
    response = client.post(
        "/api/auth/login",
        json={"phone": PHONE, "auth_key": "auth-key-1"},
    )
    assert response.status_code == 200
    data = response.get_json()["data"]
    assert data["token"]
    assert data["wrapped_dek"] == "wrapped-dek-1"
    assert data["kdf_salt"] == "kdf-salt-1"


def test_login_wrong_key(client) -> None:
    client.post("/api/auth/register", json=register_payload())
    response = client.post(
        "/api/auth/login",
        json={"phone": PHONE, "auth_key": "wrong"},
    )
    assert response.status_code == 401
    assert response.get_json()["error"]["code"] == "invalid_credentials"


def test_login_unknown_phone(client) -> None:
    response = client.post(
        "/api/auth/login",
        json={"phone": "+221700000001", "auth_key": "x"},
    )
    assert response.status_code == 401


def test_me_requires_auth(client) -> None:
    assert client.get("/api/auth/me").status_code == 401


def test_me_returns_account(client, account) -> None:
    response = client.get("/api/auth/me", headers=account["headers"])
    assert response.status_code == 200
    assert response.get_json()["data"]["phone"] == PHONE


def test_me_invalid_token(client) -> None:
    response = client.get("/api/auth/me", headers={"Authorization": "Bearer nope"})
    assert response.status_code == 401
    assert response.get_json()["error"]["code"] == "invalid_token"


def test_unknown_api_route_is_json_404(client) -> None:
    response = client.get("/api/nope")
    assert response.status_code == 404
    assert response.get_json()["error"]["code"] == "not_found"
