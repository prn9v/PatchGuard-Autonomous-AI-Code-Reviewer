from shop import products


def product_list(connection, params: dict) -> dict:
    """GET /products. `params` holds the query string of the request."""
    limit = min(int(params.get("limit", 50)), 100)
    items = products.search(connection, params.get("q", ""), limit, params.get("sort", "name"))
    return {"items": items, "count": len(items)}
