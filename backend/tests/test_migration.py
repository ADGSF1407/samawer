"""Tests for the database migration helper (SQLite -> PostgreSQL)."""

from __future__ import annotations

from datetime import datetime

import pytest
from sqlalchemy import create_engine, inspect

from samawer import db as db_module
from samawer.app import create_app
from samawer.migration import migrate_data

_SEED_TIME = datetime(2026, 11, 12, 10, 0, 0)


def _seed_source(tmp_path) -> str:
    app = create_app(
        {
            "TESTING": True,
            "DATABASE": str(tmp_path / "source.db"),
            "SECRET_KEY": "test-secret",
        }
    )
    with app.app_context():
        session = db_module.get_db()
        from samawer.models import Account, Audit, Record, Share

        account = Account(
            id="acc-1",
            phone="+221759365903",
            auth_salt="salt",
            auth_hash="hash",
            kdf_salt="kdf",
            wrapped_dek="wrapped",
            session_version=0,
            created_at=_SEED_TIME,
        )
        record = Record(
            id="rec-1",
            account_id="acc-1",
            type="vaccination",
            ciphertext="cipher",
            iv="iv",
            version=1,
            created_at=_SEED_TIME,
            updated_at=_SEED_TIME,
        )
        share = Share(
            id="shr-1",
            account_id="acc-1",
            token_hash="token",
            label="Doctor",
            ciphertext="cipher",
            iv="iv",
            expires_at=_SEED_TIME,
            revoked=0,
            created_at=_SEED_TIME,
        )
        audit = Audit(
            share_id="shr-1",
            account_id="acc-1",
            event="created",
            ip="127.0.0.1",
            user_agent="pytest",
            created_at=_SEED_TIME,
        )
        session.add_all([account, record, share])
        session.commit()
        session.add(audit)
        session.commit()
    return f"sqlite:///{tmp_path / 'source.db'}"


def test_migrate_data_copies_all_rows(tmp_path):
    source_url = _seed_source(tmp_path)
    target_url = f"sqlite:///{tmp_path / 'target.db'}"

    counts = migrate_data(source_url, target_url)

    assert counts["accounts"] == 1
    assert counts["records"] == 1
    assert counts["shares"] == 1
    assert counts["audit"] == 1


def test_migrate_data_round_trip_preserves_values(tmp_path):
    source_url = _seed_source(tmp_path)
    target_url = f"sqlite:///{tmp_path / 'target.db'}"

    migrate_data(source_url, target_url)

    source = create_engine(source_url)
    target = create_engine(target_url)
    try:
        source_row = (
            source.connect()
            .exec_driver_sql("SELECT phone, auth_hash FROM accounts WHERE id = 'acc-1'")
            .fetchone()
        )
        target_row = (
            target.connect()
            .exec_driver_sql("SELECT phone, auth_hash FROM accounts WHERE id = 'acc-1'")
            .fetchone()
        )
        assert source_row == target_row == ("+221759365903", "hash")
    finally:
        source.dispose()
        target.dispose()


def test_migrate_data_refuses_non_empty_target(tmp_path):
    source_url = _seed_source(tmp_path)
    target_url = f"sqlite:///{tmp_path / 'target.db'}"

    migrate_data(source_url, target_url)

    with pytest.raises(ValueError, match="not empty"):
        migrate_data(source_url, target_url)


def test_autoincrement_columns_detects_audit_id():
    from samawer.migration import _autoincrement_columns
    from samawer.models import Base

    audit = Base.metadata.tables["audit"]
    assert _autoincrement_columns(audit) == ["id"]


def test_migrate_data_skips_missing_tables(tmp_path):
    source_url = _seed_source(tmp_path)
    target_url = f"sqlite:///{tmp_path / 'target.db'}"

    counts = migrate_data(source_url, target_url)

    expected_tables = set(inspect(create_engine(target_url)).get_table_names())
    assert set(counts) == expected_tables
