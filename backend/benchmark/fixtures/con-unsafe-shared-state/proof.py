# A report must contain nothing of another customer.
from reports.handler import handle_report

handle_report("acme", {"revenue": 100})
assert "acme" not in handle_report("globex", {"revenue": 7})
