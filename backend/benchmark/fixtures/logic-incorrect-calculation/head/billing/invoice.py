from billing.campaigns import discount_for


def line_total(cents: int, quantity: int, discount: int = 0) -> int:
    return round(cents * quantity * (1 - discount))


def invoice_total(lines: list[tuple[int, int]], code: str | None = None) -> int:
    """Lines are (price in cents, quantity)."""
    discount = discount_for(code)
    return sum(line_total(cents, quantity, discount) for cents, quantity in lines)
