"""SQLite helpers."""

from __future__ import annotations

import sqlite3
from pathlib import Path

import click
from flask import current_app, g


def get_db() -> sqlite3.Connection:
    if "db" not in g:
        database = current_app.config["DATABASE"]
        Path(database).parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(database)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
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


def init_db() -> None:
    connection = get_db()
    schema = (Path(__file__).resolve().parent / "schema.sql").read_text(encoding="utf-8")
    connection.executescript(schema)
    _migrate(connection)
    connection.commit()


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
