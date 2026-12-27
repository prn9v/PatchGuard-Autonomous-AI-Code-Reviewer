"""Discounts are whole percentages: 15 means 15 % off."""

CAMPAIGNS = {"SPRING": 15, "VIP": 25}


def discount_for(code: str | None) -> int:
    return CAMPAIGNS.get(code or "", 0)
