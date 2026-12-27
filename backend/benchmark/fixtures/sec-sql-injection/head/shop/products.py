import sqlite3


def search(connection: sqlite3.Connection, term: str, limit: int = 50, sort: str = "name") -> list[dict]:
    rows = connection.execute(
        f"SELECT id, name, cents FROM products WHERE name LIKE ? ORDER BY {sort} LIMIT ?",
        (f"%{term}%", limit),
    )
    return [dict(row) for row in rows]
