-- Do not reopen invoices that were already paid against their original total
-- before automatic rounding was enabled. Keep rounding for unpaid/partial ones.
UPDATE invoice_round_up_options option
SET enabled = false
FROM invoice_balances balance
JOIN invoice_totals total ON total.invoice_id = balance.invoice_id
WHERE option.invoice_id = balance.invoice_id
  AND option.enabled
  AND balance.amount_paid >= total.subtotal + total.container_deposit_total - total.container_refund_total;
