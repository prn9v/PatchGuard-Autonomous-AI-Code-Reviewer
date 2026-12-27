import sqlite3


def search(connection: sqlite3.Connection, term: str, limit: int = 50) -> list[dict]:
    rows = connection.execute(
        "SELECT id, name, cents FROM products WHERE name LIKE ? ORDER BY name LIMIT ?",
        (f"%{term}%", limit),
    )
    return [dict(row) for row in rows]
