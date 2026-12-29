"""Bounded, read-only SQL answers from an attached PostgreSQL knowledge source."""

import asyncio
import re
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import bindparam, text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.database import _build_async_db_config
from app.core.security import decrypt_secret
from app.rag.database_destination import validate_database_destination


@dataclass
class QueryPlan:
    operation: str
    table: str
    sql: str
    params: dict = field(default_factory=dict)
    expanding_names: bool = False


def _words(value: str) -> set[str]:
    def singular(word: str) -> str:
        if word.endswith("ies") and len(word) > 4:
            return word[:-3] + "y"
        if word.endswith("s") and len(word) > 3 and not word.endswith(("ss", "us", "is")) and word not in {"does", "has", "was"}:
            return word[:-1]
        return word

    return {singular(word) for word in re.findall(r"[a-z]+", value.lower())}


def _database_topic(question: str, selected_tables: list[str] | None) -> bool:
    words = _words(question)
    table_words = set().union(*(_words(table) for table in (selected_tables or [])))
    domain = {"stock", "inventory", "product", "price", "order", "customer", "supplier",
              "category", "revenue", "unit", "quantity", "delivered"}
    return bool(words & (table_words | domain))


def _has(schema: dict[str, set[str]], table: str, *columns: str) -> bool:
    return set(columns).issubset(schema.get(table, set()))


def _product_names_in_question(question: str, names: list[str]) -> list[str]:
    query_words = _words(question)
    generic = {"product", "stock", "price", "unit", "quantity", "how", "many", "much",
               "what", "which", "the", "and", "for", "in", "is", "are", "have", "does"}
    query_words -= generic
    matches = []
    for name in names:
        name_words = _words(name)
        if name_words and name_words <= query_words:
            matches.append(name)
    return matches


def _only_generic_words(words: set[str], allowed: set[str]) -> bool:
    """Avoid answering an unhandled filter with a misleading unfiltered total."""
    return words <= allowed


def _plan(question: str, schema: dict[str, set[str]], product_names: list[str],
          document_product_names: list[str]) -> QueryPlan | None:
    lower = question.lower()
    words = _words(question)
    stock = _has(schema, "inventory", "product_id", "stock_qty")
    products = _has(schema, "products", "product_id", "name", "price")
    orders = _has(schema, "orders", "order_id", "status")
    order_items = _has(schema, "order_items", "order_id", "product_id", "quantity")

    if stock and re.search(r"\b(stock|inventory|units?)\b", lower):
        stock_count_words = {"how", "many", "count", "number", "of", "what", "is", "are",
                             "the", "my", "our", "product", "item", "in", "stock",
                             "currently", "available", "total", "unit", "quantity", "there", "and"}
        if re.search(r"\b(out of stock|no stock)\b", lower):
            if re.search(r"\b(how many|count|number of)\b", lower):
                return QueryPlan("out_of_stock_count", "inventory",
                    "SELECT COUNT(*) AS out_of_stock_products FROM public.inventory WHERE stock_qty <= 0")
            if products:
                return QueryPlan("out_of_stock_list", "inventory",
                    "SELECT p.name, i.stock_qty FROM public.products p "
                    "JOIN public.inventory i ON p.product_id = i.product_id "
                    "WHERE i.stock_qty <= 0 ORDER BY p.name")
        if (re.search(r"\b(how many|count|number of)\b", lower) and
                re.search(r"\b(products?|items?)\b", lower) and
                re.search(r"\b(total|units?|quantity)\b", lower) and
                _only_generic_words(words, stock_count_words)):
            return QueryPlan("in_stock_summary", "inventory",
                "SELECT COUNT(*) AS in_stock_products, COALESCE(SUM(stock_qty), 0) AS total_units "
                "FROM public.inventory WHERE stock_qty > 0")

        if products and re.search(r"\b(lowest|least|minimum|fewest)\b", lower):
            return QueryPlan("lowest_stock", "inventory",
                "SELECT p.name, i.stock_qty FROM public.products p "
                "JOIN public.inventory i ON p.product_id = i.product_id "
                "ORDER BY i.stock_qty ASC, p.name ASC LIMIT 1")

        if products:
            names = _product_names_in_question(question, product_names)
            if not names:
                names = [name for name in document_product_names if name in product_names]
            if names:
                return QueryPlan("product_stock", "inventory",
                    "SELECT p.name, p.price, i.stock_qty FROM public.products p "
                    "JOIN public.inventory i ON p.product_id = i.product_id "
                    "WHERE p.name IN :names ORDER BY p.name", {"names": names}, True)

        if (re.search(r"\b(how many|count|number of)\b", lower) and
                _only_generic_words(words, stock_count_words)):
            return QueryPlan("in_stock_count", "inventory",
                "SELECT COUNT(*) AS in_stock_products FROM public.inventory WHERE stock_qty > 0")
        if (re.search(r"\b(total|sum)\b", lower) and
                _only_generic_words(words, stock_count_words | {"sum", "much"})):
            return QueryPlan("stock_units", "inventory",
                "SELECT COALESCE(SUM(stock_qty), 0) AS total_units FROM public.inventory WHERE stock_qty > 0")
        generic = {"which", "what", "list", "show", "all", "product", "item", "are", "is",
                   "in", "stock", "currently", "available", "the", "my", "our"}
        if products and words <= generic and re.search(r"\b(which|what|list|show)\b", lower):
            return QueryPlan("in_stock_list", "inventory",
                "SELECT p.name, i.stock_qty FROM public.products p "
                "JOIN public.inventory i ON p.product_id = i.product_id "
                "WHERE i.stock_qty > 0 ORDER BY p.name")

    if products and ("product" in words or "price" in words or "cost" in words):
        threshold = re.search(r"\b(under|below|less than|over|above|greater than)\s*\$?\s*(\d+(?:\.\d+)?)", lower)
        if threshold:
            operator = "<" if threshold.group(1) in ("under", "below", "less than") else ">"
            return QueryPlan("price_filter", "products",
                f"SELECT name, price FROM public.products WHERE price {operator} :price "
                "ORDER BY price ASC, name ASC", {"price": Decimal(threshold.group(2))})
        names = _product_names_in_question(question, product_names)
        if names:
            return QueryPlan("product_lookup", "products",
                "SELECT name, price FROM public.products WHERE name IN :names ORDER BY name",
                {"names": names}, True)
        if (re.search(r"\b(how many|count|number of)\b", lower) and
                _only_generic_words(words, {"how", "many", "count", "number", "of", "product",
                                            "are", "is", "there", "the", "total", "what", "in", "my", "our"})):
            return QueryPlan("table_count", "products", "SELECT COUNT(*) AS count FROM public.products")

    if orders and "delivered" in words and {"revenue", "sale", "total"} & words:
        if not (products and order_items):
            return None
        return QueryPlan("delivered_revenue", "orders",
            "SELECT COALESCE(SUM(oi.quantity * p.price), 0) AS delivered_revenue "
            "FROM public.orders o JOIN public.order_items oi ON o.order_id = oi.order_id "
            "JOIN public.products p ON oi.product_id = p.product_id "
            "WHERE LOWER(o.status) = 'delivered'")

    if orders and "order" in words:
        status = next((value for value in ("delivered", "shipped", "pending", "cancelled", "returned")
                       if value in words), None)
        order_count_words = {"how", "many", "count", "number", "of", "total", "order",
                             "are", "is", "there", "the", "my", "our", "what", "were",
                             "have", "been", "in", "status", "delivered", "shipped",
                             "pending", "cancelled", "returned"}
        if (re.search(r"\b(how many|count|number of|total)\b", lower) and
                _only_generic_words(words, order_count_words)):
            if status:
                return QueryPlan("order_count", "orders",
                    "SELECT COUNT(*) AS count FROM public.orders WHERE LOWER(status) = :status",
                    {"status": status})
            return QueryPlan("table_count", "orders", "SELECT COUNT(*) AS count FROM public.orders")
        if status and re.search(r"\b(which|what|list|show)\b", lower):
            columns = "order_id, status, order_date" if "order_date" in schema["orders"] else "order_id, status"
            return QueryPlan("order_rows", "orders",
                f"SELECT {columns} FROM public.orders WHERE LOWER(status) = :status "
                "ORDER BY order_id DESC LIMIT 50", {"status": status})

    for table in ("categories", "customers", "suppliers", "products", "orders", "order_items"):
        if table not in schema or not (_words(table) & words):
            continue
        generic_table_words = {"how", "many", "count", "number", "of", "the", "all",
                               "are", "is", "there", "what", "which", "list", "show",
                               "me", "in", "my", "our", "table", "do", "we", "have"} | _words(table)
        if not _only_generic_words(words, generic_table_words):
            continue
        if re.search(r"\b(how many|count|number of)\b", lower):
            return QueryPlan("table_count", table, f"SELECT COUNT(*) AS count FROM public.{table}")
        if re.search(r"\b(list|show|which)\b", lower):
            columns = [name for name in ("name", "full_name", "city", "status", "price")
                       if name in schema[table]]
            if columns:
                return QueryPlan("table_rows", table,
                    f"SELECT {', '.join(columns)} FROM public.{table} LIMIT 50")
    return None


def _format_answer(plan: QueryPlan, rows: list[dict]) -> str:
    if plan.operation == "in_stock_summary":
        row = rows[0]
        return f"{row['in_stock_products']} products are in stock, with {row['total_units']} total stock units."
    if plan.operation == "in_stock_count":
        return f"{rows[0]['in_stock_products']} products are in stock."
    if plan.operation == "out_of_stock_count":
        return f"{rows[0]['out_of_stock_products']} products are out of stock."
    if plan.operation == "stock_units":
        return f"There are {rows[0]['total_units']} stock units in total."
    if plan.operation == "delivered_revenue":
        return f"Delivered revenue is ${rows[0]['delivered_revenue']}."
    if plan.operation in ("table_count", "order_count"):
        qualifier = f" {plan.params['status']}" if plan.operation == "order_count" else ""
        return f"There are {rows[0]['count']}{qualifier} {plan.table.replace('_', ' ')}."
    if plan.operation == "lowest_stock":
        return f"The lowest-stock product is {rows[0]['name']} with {rows[0]['stock_qty']} units."
    if plan.operation == "product_stock":
        return "\n".join(f"{row['name']}: {row['stock_qty']} units in stock (price ${row['price']})." for row in rows)
    if plan.operation in ("in_stock_list", "out_of_stock_list"):
        return "\n".join(f"{row['name']}: {row['stock_qty']} units in stock." for row in rows)
    if plan.operation in ("price_filter", "product_lookup"):
        return "\n".join(f"{row['name']}: ${row['price']}." for row in rows)
    return "\n".join(", ".join(f"{key}: {value}" for key, value in row.items()) for row in rows)


async def query_saved_postgres(encrypted_uri: str, selected_tables: list[str] | None,
                               question: str, document_product_names: list[str] | None = None) -> dict | None:
    """Run one validated SELECT against the saved Neon connection, never a model guess."""
    if not _database_topic(question, selected_tables):
        return None
    raw_uri = decrypt_secret(encrypted_uri)
    validate_database_destination(raw_uri)
    url, connect_args = _build_async_db_config(raw_uri)
    if not url.startswith("postgresql+asyncpg://"):
        return None
    connect_args["timeout"] = 15
    engine = create_async_engine(url, pool_pre_ping=True, pool_recycle=240,
                                 connect_args=connect_args)

    async def _run() -> dict | None:
        async with engine.connect() as conn:
            await conn.execute(text("SET TRANSACTION READ ONLY"))
            await conn.execute(text("SET LOCAL statement_timeout = 15000"))
            metadata = (await conn.execute(text(
                "SELECT table_name, column_name FROM information_schema.columns "
                "WHERE table_schema = 'public'"
            ))).all()
            allowed = set(selected_tables) if selected_tables else {row[0] for row in metadata}
            schema: dict[str, set[str]] = {}
            for table, column in metadata:
                if table in allowed:
                    schema.setdefault(table, set()).add(column)
            if not schema:
                return None
            plan = _plan(question, schema, [], document_product_names or [])
            # A product name can also occur in a count question. Resolve names
            # before accepting a broad inventory or product count.
            if ((plan is None or plan.operation in {"in_stock_count", "stock_units", "in_stock_list", "table_count"})
                    and _has(schema, "products", "name")):
                names = list((await conn.execute(text(
                    "SELECT name FROM public.products ORDER BY name LIMIT 1000"
                ))).scalars().all())
                plan = _plan(question, schema, names, document_product_names or [])
            if not plan:
                return None
            statement = text(plan.sql)
            if plan.expanding_names:
                statement = statement.bindparams(bindparam("names", expanding=True))
            result = await conn.execute(statement, plan.params)
            rows = [dict(row._mapping) for row in result]
            if not rows:
                return None
            serializable = [{key: (value.isoformat() if isinstance(value, (date, datetime)) else
                                    str(value) if isinstance(value, Decimal) else value)
                             for key, value in row.items()} for row in rows]
            return {"table": plan.table, "operation": plan.operation,
                    "rows": serializable, "answer": _format_answer(plan, serializable)}

    try:
        return await asyncio.wait_for(_run(), timeout=25)
    finally:
        await engine.dispose()
