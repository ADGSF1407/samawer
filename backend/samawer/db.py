"""SQLAlchemy helpers."""

from __future__ import annotations

import sqlite3
import time
from pathlib import Path

import click
from flask import current_app, g
from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import scoped_session, sessionmaker

from samawer.models import Base

_INIT_ATTEMPTS = 30
_INIT_BACKOFF_SECONDS = 0.1

_engines: dict[str, Engine] = {}


def _database_url() -> str:
    config = current_app.config
    url = config.get("DATABASE_URL")
    if url:
        return url
    return f"sqlite:///{config['DATABASE']}"


def _engine_for(database: str, url: str) -> Engine:
    is_sqlite = url.startswith("sqlite")
    if is_sqlite:
        Path(database).parent.mkdir(parents=True, exist_ok=True)
    connect_args = {"timeout": 5.0} if is_sqlite else {}
    engine = create_engine(url, connect_args=connect_args)

    if is_sqlite:

        @event.listens_for(engine, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys = ON")
            cursor.execute("PRAGMA busy_timeout = 5000")
            cursor.close()

    return engine


def _engine() -> Engine:
    url = _database_url()
    engine = _engines.get(url)
    if engine is None:
        engine = _engine_for(current_app.config["DATABASE"], url)
        _engines[url] = engine
    return engine


def get_db():
    if "db" not in g:
        g.db = scoped_session(sessionmaker(bind=_engine()))
    return g.db()


def close_db(_error: BaseException | None = None) -> None:
    factory = g.pop("db", None)
    if factory is not None:
        factory.remove()


def _apply_schema(connection) -> None:
    Base.metadata.create_all(bind=connection)


def _is_locked(error: Exception) -> bool:
    message = str(error).lower()
    return "locked" in message or "busy" in message


def init_db() -> None:
    engine = _engine()
    for attempt in range(_INIT_ATTEMPTS):
        try:
            with engine.connect() as connection:
                _apply_schema(connection)
            return
        except (sqlite3.OperationalError, OperationalError) as error:
            if not _is_locked(error) or attempt == _INIT_ATTEMPTS - 1:
                raise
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
