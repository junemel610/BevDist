-- RESTORE rows store the reverse invoice direction. Apply their signed
-- inbound and outbound values to the original destination and source respectively.
CREATE OR REPLACE VIEW invoice_totals AS
SELECT i.id AS invoice_id,
  coalesce(lines.subtotal, 0) AS subtotal,
  coalesce(adjustments.refund_total, 0) AS container_refund_total,
  coalesce(lines.subtotal, 0) + coalesce(adjustments.deposit_total, 0) - coalesce(adjustments.refund_total, 0)
    + coalesce(transfers.net_in, 0)
    + CASE WHEN coalesce(rounding.enabled, false) THEN
      ceil(coalesce(lines.subtotal, 0) + coalesce(adjustments.deposit_total, 0) - coalesce(adjustments.refund_total, 0)
        + coalesce(transfers.net_in, 0))
      - (coalesce(lines.subtotal, 0) + coalesce(adjustments.deposit_total, 0) - coalesce(adjustments.refund_total, 0)
        + coalesce(transfers.net_in, 0))
      ELSE 0 END AS total_amount,
  coalesce(adjustments.deposit_total, 0) AS container_deposit_total,
  CASE WHEN coalesce(rounding.enabled, false) THEN
    ceil(coalesce(lines.subtotal, 0) + coalesce(adjustments.deposit_total, 0) - coalesce(adjustments.refund_total, 0)
      + coalesce(transfers.net_in, 0))
    - (coalesce(lines.subtotal, 0) + coalesce(adjustments.deposit_total, 0) - coalesce(adjustments.refund_total, 0)
      + coalesce(transfers.net_in, 0))
    ELSE 0 END AS round_up_adjustment,
  coalesce(lines.subtotal, 0) + coalesce(adjustments.deposit_total, 0) - coalesce(adjustments.refund_total, 0)
    + CASE WHEN coalesce(rounding.enabled, false) THEN
      ceil(coalesce(lines.subtotal, 0) + coalesce(adjustments.deposit_total, 0) - coalesce(adjustments.refund_total, 0)
        + coalesce(transfers.net_in, 0))
      - (coalesce(lines.subtotal, 0) + coalesce(adjustments.deposit_total, 0) - coalesce(adjustments.refund_total, 0)
        + coalesce(transfers.net_in, 0))
      ELSE 0 END AS sales_total_amount,
  coalesce(transfers.net_in, 0) AS previous_balance_total,
  coalesce(transfers.net_out, 0) AS balance_carried_forward
FROM invoices i
LEFT JOIN invoice_round_up_options rounding ON rounding.invoice_id = i.id
LEFT JOIN (SELECT invoice_id, sum(line_total) AS subtotal
  FROM invoice_items WHERE is_active GROUP BY invoice_id) lines ON lines.invoice_id = i.id
LEFT JOIN (
  SELECT invoice_id,
    sum(refund_total) FILTER (WHERE entry_kind = 'return') AS refund_total,
    sum(refund_total) FILTER (WHERE entry_kind = 'deposit') AS deposit_total
  FROM invoice_container_returns WHERE is_active GROUP BY invoice_id
) adjustments ON adjustments.invoice_id = i.id
LEFT JOIN (
  SELECT invoice_id, sum(net_in) AS net_in, sum(net_out) AS net_out
  FROM (
    SELECT
      CASE WHEN transfer_type = 'RESTORE' THEN from_invoice_id ELSE to_invoice_id END AS invoice_id,
      CASE WHEN transfer_type = 'RESTORE' THEN -amount ELSE amount END AS net_in,
      0::numeric AS net_out
    FROM invoice_balance_transfers
    UNION ALL
    SELECT
      CASE WHEN transfer_type = 'RESTORE' THEN to_invoice_id ELSE from_invoice_id END AS invoice_id,
      0::numeric AS net_in,
      CASE WHEN transfer_type = 'RESTORE' THEN -amount ELSE amount END AS net_out
    FROM invoice_balance_transfers
  ) entries GROUP BY 1
) transfers ON transfers.invoice_id = i.id;

