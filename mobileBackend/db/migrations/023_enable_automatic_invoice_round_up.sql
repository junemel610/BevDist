-- Apply automatic rounding to historical invoices as well as future invoices.
INSERT INTO invoice_round_up_options(invoice_id, enabled)
SELECT id, true FROM invoices
ON CONFLICT (invoice_id) DO UPDATE SET enabled = true;
