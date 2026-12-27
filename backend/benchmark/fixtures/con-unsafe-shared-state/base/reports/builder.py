class ReportBuilder:
    """Collects rows and renders them once."""

    def __init__(self) -> None:
        self.rows: list[str] = []

    def add(self, label: str, value: int) -> None:
        self.rows.append(f"{label}: {value}")

    def render(self) -> str:
        return "\n".join(self.rows)
