from reports.builder import ReportBuilder

builder = ReportBuilder()


def handle_report(customer: str, figures: dict[str, int]) -> str:
    """Runs in a thread pool, one call per request."""
    builder.add(f"Customer {customer}", len(figures))
    for label, value in figures.items():
        builder.add(label, value)
    return builder.render()
