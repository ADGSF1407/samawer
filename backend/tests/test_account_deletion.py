"""NFR-06: account deletion purges every account-owned row."""

from __future__ import annotations

from samawer import db as db_module
from samawer.models import Account, Audit, Record, Rotation, RotationItem, Share
from samawer.routes.auth import _now

TS = _now()


def _seed_account_data(app, account_id: str) -> None:
    with app.app_context():
        session = db_module.get_db()
        session.add_all(
            [
                Record(
                    id="rec-1",
                    account_id=account_id,
                    type="vaccination",
                    ciphertext="cipher-1",
                    iv="iv-1",
                    version=1,
                    created_at=TS,
                    updated_at=TS,
                ),
                Record(
                    id="rec-2",
                    account_id=account_id,
                    type="observation",
                    ciphertext="cipher-2",
                    iv="iv-2",
                    version=1,
                    created_at=TS,
                    updated_at=TS,
                ),
            ]
        )
        session.commit()
        session.add(
            Share(
                id="shr-1",
                account_id=account_id,
                token_hash="token-1",
                label="Doctor",
                ciphertext="cipher-3",
                iv="iv-3",
                expires_at=TS,
                revoked=0,
                created_at=TS,
            )
        )
        session.commit()
        session.add_all(
            [
                Audit(
                    share_id="shr-1",
                    account_id=account_id,
                    event="created",
                    ip="127.0.0.1",
                    user_agent="pytest",
                    created_at=TS,
                ),
                Rotation(
                    id="rot-1",
                    account_id=account_id,
                    record_key="new-key",
                    created_at=TS,
                ),
            ]
        )
        session.commit()
        session.add(
            RotationItem(
                rotation_id="rot-1",
                record_id="rec-1",
                ciphertext="staged",
                iv="iv",
            )
        )
        session.commit()


def _counts(app) -> dict[str, int]:
    with app.app_context():
        session = db_module.get_db()
        return {
            "accounts": session.query(Account).count(),
            "records": session.query(Record).count(),
            "shares": session.query(Share).count(),
            "rotations": session.query(Rotation).count(),
            "rotation_items": session.query(RotationItem).count(),
            "audit": session.query(Audit).count(),
        }


def test_delete_account_requires_auth(client):
    assert client.delete("/api/auth/account").status_code == 401


def test_delete_account_purges_all_data(client, app, account):
    _seed_account_data(app, _account_id(client, account))
    response = client.delete("/api/auth/account", headers=account["headers"])

    assert response.status_code == 200
    assert response.get_json()["data"] == {"deleted": True}

    counts = _counts(app)
    assert counts["accounts"] == 0
    assert counts["records"] == 0
    assert counts["shares"] == 0
    assert counts["rotations"] == 0
    assert counts["rotation_items"] == 0
    assert counts["audit"] == 1

    with app.app_context():
        session = db_module.get_db()
        entry = session.query(Audit).one()
        assert entry.event == "account_deleted"
        assert entry.account_id is None
        assert entry.share_id is None


def test_deleted_phone_can_register_again(client, account):
    client.delete("/api/auth/account", headers=account["headers"])

    from tests.conftest import register_payload

    response = client.post("/api/auth/register", json=register_payload())
    assert response.status_code == 201


def test_old_token_rejected_after_deletion(client, app, account):
    account_id = _account_id(client, account)
    _seed_account_data(app, account_id)
    client.delete("/api/auth/account", headers=account["headers"])

    response = client.get("/api/records", headers=account["headers"])
    assert response.status_code == 401


def _account_id(client, account) -> str:
    response = client.get("/api/auth/me", headers=account["headers"])
    return response.get_json()["data"]["id"]
