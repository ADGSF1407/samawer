"""Tests for database initialisation resilience."""

from __future__ import annotations

import sqlite3

import pytest

from samawer import db as db_module
from samawer.app import create_app


def make_app(tmp_path):
    return create_app(
        {
            "TESTING": True,
            "DATABASE": str(tmp_path / "test.db"),
            "SECRET_KEY": "test-secret",
        }
    )


def test_init_db_retries_when_database_is_locked(tmp_path, monkeypatch):
    app = make_app(tmp_path)
    apply_schema = db_module._apply_schema
    calls = {"count": 0}

    def flaky_schema(connection):
        calls["count"] += 1
        if calls["count"] == 1:
            raise sqlite3.OperationalError("database is locked")
        apply_schema(connection)

    monkeypatch.setattr(db_module, "_apply_schema", flaky_schema)

    with app.app_context():
        db_module.init_db()

    assert calls["count"] == 2


def test_init_db_retries_when_database_is_busy(tmp_path, monkeypatch):
    app = make_app(tmp_path)
    apply_schema = db_module._apply_schema
    calls = {"count": 0}

    def busy_schema(connection):
        calls["count"] += 1
        if calls["count"] == 1:
            raise sqlite3.OperationalError("database is busy")
        apply_schema(connection)

    monkeypatch.setattr(db_module, "_apply_schema", busy_schema)

    with app.app_context():
        db_module.init_db()

    assert calls["count"] == 2


def test_init_db_does_not_retry_other_errors(tmp_path, monkeypatch):
    app = make_app(tmp_path)
    calls = {"count": 0}

    def broken_schema(_connection):
        calls["count"] += 1
        raise sqlite3.OperationalError("disk I/O error")

    monkeypatch.setattr(db_module, "_apply_schema", broken_schema)

    with app.app_context():
        with pytest.raises(sqlite3.OperationalError, match="disk I/O error"):
            db_module.init_db()

    assert calls["count"] == 1
