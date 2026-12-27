import sqlite3

SORT_COLUMNS = {"name": "name", "price": "cents"}


def search(connection: sqlite3.Connection, term: str, sort: str = "name") -> list[str]:
    column = SORT_COLUMNS.get(sort, "name")
    rows = connection.execute(f"SELECT name FROM products WHERE name LIKE ? ORDER BY {column}", (f"%{term}%",))
    return [name for (name,) in rows]
