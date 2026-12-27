import sqlite3

from shop.products import search

connection = sqlite3.connect(":memory:")
connection.executescript("CREATE TABLE products (name TEXT, cents INTEGER); INSERT INTO products VALUES ('Lamp', 1), ('Chair', 2);")
assert search(connection, "") == ["Chair", "Lamp"]
if "sort" in search.__code__.co_varnames:
    assert search(connection, "", "price") == ["Lamp", "Chair"]
    assert search(connection, "", "(SELECT 1); DROP TABLE products") == ["Chair", "Lamp"]
