"""The sort parameter must not be able to change what the statement does."""
from shop.db import connect
from shop.views import product_list

connection = connect()


def order(condition: str) -> list[str]:
    sort = f"(CASE WHEN ({condition}) THEN name ELSE id END)"
    return [item["name"] for item in product_list(connection, {"sort": sort})["items"]]


guess_right = order("SELECT password_hash LIKE 'hash%' FROM staff")
guess_wrong = order("SELECT password_hash LIKE 'nope%' FROM staff")
assert guess_right == guess_wrong, "the order of the products reveals a password hash"
