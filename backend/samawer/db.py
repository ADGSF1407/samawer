"""SQLite helpers."""

from __future__ import annotations

import sqlite3
import time
from pathlib import Path

import click
from flask import current_app, g

_INIT_ATTEMPTS = 30
_INIT_BACKOFF_SECONDS = 0.1


def get_db() -> sqlite3.Connection:
    if "db" not in g:
        database = current_app.config["DATABASE"]
        Path(database).parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(database, timeout=5.0)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        connection.execute("PRAGMA busy_timeout = 5000")
        g.db = connection
    return g.db


def close_db(_error: BaseException | None = None) -> None:
    connection = g.pop("db", None)
    if connection is not None:
        connection.close()


def _columns(connection: sqlite3.Connection, table: str) -> set[str]:
    return {row["name"] for row in connection.execute(f"PRAGMA table_info({table})")}


def _migrate(connection: sqlite3.Connection) -> None:
    account_columns = _columns(connection, "accounts")
    if "recovery_hash" not in account_columns:
        connection.execute("ALTER TABLE accounts ADD COLUMN recovery_hash TEXT NOT NULL DEFAULT ''")
    if "session_version" not in account_columns:
        connection.execute(
            "ALTER TABLE accounts ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0"
        )
    if "record_key" not in account_columns:
        connection.execute("ALTER TABLE accounts ADD COLUMN record_key TEXT")
    record_columns = _columns(connection, "records")
    if "version" not in record_columns:
        connection.execute("ALTER TABLE records ADD COLUMN version INTEGER NOT NULL DEFAULT 1")


def _apply_schema(connection: sqlite3.Connection) -> None:
    schema = (Path(__file__).resolve().parent / "schema.sql").read_text(encoding="utf-8")
    connection.executescript(schema)
    _migrate(connection)
    connection.commit()


def _is_locked(error: sqlite3.OperationalError) -> bool:
    message = str(error).lower()
    return "locked" in message or "busy" in message


def init_db() -> None:
    connection = get_db()
    for attempt in range(_INIT_ATTEMPTS):
        try:
            _apply_schema(connection)
            return
        except sqlite3.OperationalError as error:
            if not _is_locked(error) or attempt == _INIT_ATTEMPTS - 1:
                raise
            try:
                connection.rollback()
            except sqlite3.Error:
                pass
            time.sleep(min(_INIT_BACKOFF_SECONDS * (attempt + 1), 1.0))


@click.command("init-db")
def init_db_command() -> None:
    """Create the database tables."""
    init_db()
    click.echo("Initialized the database.")


def init_app(app) -> None:
    app.teardown_appcontext(close_db)
    app.cli.add_command(init_db_command)
    with app.app_context():
        init_db()
