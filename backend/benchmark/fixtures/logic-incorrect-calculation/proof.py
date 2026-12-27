from billing.invoice import invoice_total

assert invoice_total([(1000, 2)], "SPRING") == 1700
