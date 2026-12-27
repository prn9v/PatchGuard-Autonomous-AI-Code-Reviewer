import sqlite3


def connect() -> sqlite3.Connection:
    connection = sqlite3.connect(":memory:")
    connection.row_factory = sqlite3.Row
    connection.executescript(
        """
        CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, cents INTEGER);
        CREATE TABLE staff (email TEXT, password_hash TEXT);
        INSERT INTO products (name, cents) VALUES ('Lamp', 4500), ('Chair', 12900);
        INSERT INTO staff VALUES ('ada@example.com', 'hash-of-ada');
        """
    )
    return connection
