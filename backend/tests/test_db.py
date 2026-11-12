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


def test_database_url_prefers_explicit_url(tmp_path):
    app = make_app(tmp_path)
    postgres_url = "postgresql+psycopg2://samawer:samawer@localhost:5432/samawer"
    app.config["DATABASE_URL"] = postgres_url

    with app.app_context():
        assert db_module._database_url() == postgres_url


def test_database_url_defaults_to_sqlite_path(tmp_path):
    app = make_app(tmp_path)

    with app.app_context():
        assert db_module._database_url() == f"sqlite:///{app.config['DATABASE']}"


def test_engine_for_skips_sqlite_pragmas_for_postgres(monkeypatch, tmp_path):
    listened = []
    monkeypatch.setattr(
        db_module.event,
        "listens_for",
        lambda target, identifier: listened.append(identifier) or (lambda fn: fn),
    )
    requested = {}
    real_create_engine = db_module.create_engine

    def fake_create_engine(url, connect_args=None):
        requested["url"] = url
        requested["connect_args"] = connect_args
        return real_create_engine("sqlite://")

    monkeypatch.setattr(db_module, "create_engine", fake_create_engine)

    url = "postgresql+psycopg2://samawer:samawer@localhost:5432/samawer"
    engine = db_module._engine_for(str(tmp_path / "unused.db"), url)

    assert requested["url"] == url
    assert requested["connect_args"] == {}
    assert listened == []
    assert engine.url.render_as_string() == "sqlite://"


def test_engine_for_attaches_pragmas_to_sqlite(monkeypatch, tmp_path):
    listened = []
    monkeypatch.setattr(
        db_module.event,
        "listens_for",
        lambda target, identifier: listened.append(identifier) or (lambda fn: fn),
    )

    database = str(tmp_path / "test.db")
    engine = db_module._engine_for(database, f"sqlite:///{database}")

    assert listened == ["connect"]
    assert engine.url.database == database
