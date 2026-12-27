import sqlite3


def search(connection: sqlite3.Connection, term: str) -> list[str]:
    rows = connection.execute("SELECT name FROM products WHERE name LIKE ? ORDER BY name", (f"%{term}%",))
    return [name for (name,) in rows]
