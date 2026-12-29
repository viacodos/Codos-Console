import asyncio
from app.rag.database_destination import validate_database_destination
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.ext.asyncio import create_async_engine
from app.core.database import _build_async_db_config
from app.core.security import decrypt_secret
from app.rag.sql_answering import query_saved_postgres


async def query_external_db(encrypted_uri: str, selected_tables: list[str] | None,
                            question: str) -> dict | None:
    """Compatibility entry point for read-only PostgreSQL knowledge queries."""
    return await query_saved_postgres(encrypted_uri, selected_tables, question)


def _normalize_sync_uri(connection_uri: str) -> str:
    """Ensures SQLAlchemy uses synchronous drivers for external DB introspection."""
    uri = connection_uri.strip()
    if uri.startswith("postgres://"):
        uri = "postgresql+psycopg2://" + uri[len("postgres://"):]
    elif uri.startswith("postgresql://"):
        uri = "postgresql+psycopg2://" + uri[len("postgresql://"):]
    elif uri.startswith("mysql://"):
        uri = "mysql+pymysql://" + uri[len("mysql://"):]
    return uri


async def test_and_inspect_external_db(connection_uri: str) -> dict:
    """Inspect the public schema independently of model loading or indexing."""
    validate_database_destination(connection_uri)
    if connection_uri.strip().startswith(("postgres://", "postgresql://", "postgresql+asyncpg://")):
        url, connect_args = _build_async_db_config(connection_uri)
        engine = create_async_engine(url, pool_pre_ping=True, pool_recycle=240,
                                     connect_args=connect_args)
        try:
            async with engine.connect() as conn:
                await conn.execute(text("SET TRANSACTION READ ONLY"))
                await conn.execute(text("SET LOCAL statement_timeout = 15000"))
                tables = list((await conn.execute(text(
                    "SELECT table_name FROM information_schema.tables "
                    "WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name"
                ))).scalars().all())
                columns = {table: [] for table in tables}
                rows = (await conn.execute(text(
                    "SELECT table_name, column_name, data_type FROM information_schema.columns "
                    "WHERE table_schema = 'public' ORDER BY table_name, ordinal_position"
                ))).all()
                for table, column, data_type in rows:
                    if table in columns:
                        columns[table].append({"name": column, "data_type": data_type})
            result = {"connected": True, "tables": tables, "columns": columns}
            return result
        finally:
            await engine.dispose()

    def _inspect():
        sync_uri = _normalize_sync_uri(connection_uri)
        ext_engine = create_engine(sync_uri, pool_pre_ping=True, pool_recycle=240,
                                   connect_args={"connect_timeout": 15})
        try:
            with ext_engine.connect() as conn:
                if ext_engine.dialect.name == "postgresql":
                    conn.execute(text("SET statement_timeout = 15000"))
                conn.execute(text("SELECT 1"))
                if ext_engine.dialect.name == "postgresql":
                    tables = [r[0] for r in conn.execute(text(
                        "SELECT table_name FROM information_schema.tables "
                        "WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name"
                    ))]
                    columns = {table: [] for table in tables}
                    for row in conn.execute(text(
                        "SELECT table_name, column_name, data_type FROM information_schema.columns "
                        "WHERE table_schema = 'public' ORDER BY table_name, ordinal_position"
                    )):
                        if row[0] in columns:
                            columns[row[0]].append({"name": row[1], "data_type": row[2]})
                else:
                    inspector = inspect(conn)
                    tables = inspector.get_table_names()
                    columns = {table: [{"name": c["name"], "data_type": str(c["type"])}
                                       for c in inspector.get_columns(table)] for table in tables}
            return {"connected": True, "tables": tables, "columns": columns}
        finally:
            ext_engine.dispose()

    result = await asyncio.to_thread(_inspect)
    return result


async def extract_rows_from_external_db(
    encrypted_uri: str,
    selected_tables: list[str] | None = None,
    max_rows_per_table: int = 250,
) -> list[dict]:
    """
    Safely reads rows (SELECT only) from connected user database tables and serializes them
    into structured text passages ready for vector embedding alongside uploaded documents.
    """
    raw_uri = decrypt_secret(encrypted_uri)
    validate_database_destination(raw_uri)

    def _fetch():
        sync_uri = _normalize_sync_uri(raw_uri)
        ext_engine = create_engine(sync_uri, pool_pre_ping=True, pool_recycle=240,
                                   connect_args={"connect_timeout": 15})
        passages: list[dict] = []
        try:
            inspector = inspect(ext_engine)
            all_tables = inspector.get_table_names(schema="public" if ext_engine.dialect.name == "postgresql" else None)
            target_tables = (
                [t for t in selected_tables if t in all_tables]
                if selected_tables
                else all_tables[:10]
            )

            with ext_engine.connect() as conn:
                for table_name in target_tables:
                    # Quote identifier safely using dialect preparer
                    quoted_table = ext_engine.dialect.identifier_preparer.quote(table_name)
                    schema = '"public".' if ext_engine.dialect.name == "postgresql" else ""
                    result = conn.execute(text(f"SELECT * FROM {schema}{quoted_table} LIMIT :lim"), {"lim": max_rows_per_table})
                    columns = list(result.keys())
                    for idx, row in enumerate(result.fetchall()):
                        row_dict = dict(zip(columns, row))
                        formatted = f"[Table: {table_name}] " + " | ".join(
                            f"{col}: {val}" for col, val in row_dict.items() if val is not None
                        )
                        passages.append({
                            "table": table_name,
                            "row_index": idx,
                            "text": formatted,
                        })
            return passages
        finally:
            ext_engine.dispose()

    return await asyncio.to_thread(_fetch)
