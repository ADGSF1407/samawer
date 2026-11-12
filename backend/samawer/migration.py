"""Copy all data from a source database to a target (e.g. SQLite -> PostgreSQL).

Usage:
    python -m samawer.migration --source sqlite:///instance/samawer.db \
        --target postgresql+psycopg2://samawer:samawer@localhost:5432/samawer
"""

from __future__ import annotations

import argparse

from sqlalchemy import Integer, MetaData, create_engine, inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.sql.schema import Table

from samawer.models import Base


def _autoincrement_columns(table: Table) -> list[str]:
    return [
        column.name
        for column in table.primary_key.columns
        if column.autoincrement is True
        or (column.autoincrement == "auto" and isinstance(column.type, Integer))
    ]


def _reset_postgres_sequences(target: Engine, copied: dict[str, int]) -> None:
    """Realign identity sequences after importing explicit primary keys."""
    if target.dialect.name != "postgresql":
        return
    for table in Base.metadata.sorted_tables:
        for column_name in _autoincrement_columns(table):
            if copied.get(table.name, 0) == 0:
                continue
            with target.begin() as connection:
                connection.execute(
                    text(
                        f"SELECT setval(pg_get_serial_sequence('{table.name}', '{column_name}'), "
                        f'COALESCE(MAX({column_name}), 1), MAX({column_name}) IS NOT NULL) '
                        f'FROM "{table.name}"'
                    )
                )


def migrate_data(source_url: str, target_url: str) -> dict[str, int]:
    """Copy every row from ``source_url`` into ``target_url``.

    Returns a mapping of table name to copied row count. Refuses to run
    against a target that already contains tables, so an accidental second
    run cannot duplicate data.
    """
    source = create_engine(source_url)
    target = create_engine(target_url)
    try:
        existing = set(inspect(target).get_table_names())
        if existing:
            raise ValueError(
                f"Target database is not empty ({len(existing)} tables found). "
                "Refusing to migrate into a non-empty database."
            )

        source_metadata = MetaData()
        source_metadata.reflect(bind=source)
        Base.metadata.create_all(bind=target)

        counts: dict[str, int] = {}
        with source.connect() as source_connection, target.begin() as target_connection:
            for table in Base.metadata.sorted_tables:
                source_table = source_metadata.tables.get(table.name)
                if source_table is None:
                    counts[table.name] = 0
                    continue
                rows = source_connection.execute(source_table.select()).mappings().all()
                if rows:
                    target_connection.execute(table.insert(), list(rows))
                counts[table.name] = len(rows)
        _reset_postgres_sequences(target, counts)
        return counts
    finally:
        source.dispose()
        target.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(description="Migrate SamaWér data to a new database.")
    parser.add_argument("--source", required=True, help="Source SQLAlchemy URL (SQLite)")
    parser.add_argument("--target", required=True, help="Target SQLAlchemy URL (PostgreSQL)")
    args = parser.parse_args()

    counts = migrate_data(args.source, args.target)
    for table, count in sorted(counts.items()):
        print(f"{table}: {count} row(s)")


if __name__ == "__main__":
    main()
