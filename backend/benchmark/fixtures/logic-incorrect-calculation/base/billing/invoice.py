from billing.campaigns import discount_for


def line_total(cents: int, quantity: int) -> int:
    return cents * quantity


def invoice_total(lines: list[tuple[int, int]], code: str | None = None) -> int:
    """Lines are (price in cents, quantity)."""
    total = sum(line_total(cents, quantity) for cents, quantity in lines)
    return round(total * (100 - discount_for(code)) / 100)
