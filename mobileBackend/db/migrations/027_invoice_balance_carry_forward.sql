-- Carry a customer's dispatched outstanding balance into the next invoice while
-- retaining an append-only ledger that can also record later invoice corrections.
CREATE TABLE invoice_balance_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_invoice_id uuid NOT NULL REFERENCES invoices(id),
  to_invoice_id uuid NOT NULL REFERENCES invoices(id),
  amount numeric(12,2) NOT NULL CHECK (amount <> 0),
  transfer_type text NOT NULL CHECK (transfer_type IN ('CARRY_FORWARD', 'RESTORE', 'ADJUSTMENT')),
  reverses_transfer_id uuid UNIQUE REFERENCES invoice_balance_transfers(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL REFERENCES app_users(id),
  CHECK (from_invoice_id <> to_invoice_id),
  CHECK ((transfer_type IN ('CARRY_FORWARD', 'ADJUSTMENT') AND reverses_transfer_id IS NULL)
    OR (transfer_type = 'RESTORE' AND reverses_transfer_id IS NOT NULL)),
  CHECK (transfer_type <> 'CARRY_FORWARD' OR amount > 0)
);
CREATE INDEX invoice_balance_transfers_from ON invoice_balance_transfers(from_invoice_id);
CREATE INDEX invoice_balance_transfers_to ON invoice_balance_transfers(to_invoice_id);

CREATE FUNCTION validate_invoice_balance_transfer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE source invoices; target invoices; original invoice_balance_transfers; active_amount numeric;
BEGIN
  SELECT * INTO source FROM invoices WHERE id = NEW.from_invoice_id;
  SELECT * INTO target FROM invoices WHERE id = NEW.to_invoice_id;
  IF source.id IS NULL OR target.id IS NULL OR source.customer_id <> target.customer_id THEN
    RAISE EXCEPTION 'Balance transfers must link invoices for the same customer';
  END IF;
  IF NEW.transfer_type = 'CARRY_FORWARD' THEN
    IF source.delivered_at IS NULL OR source.cancelled_at IS NOT NULL OR target.cancelled_at IS NOT NULL THEN
      RAISE EXCEPTION 'Only active dispatched balances can be carried forward';
    END IF;
    IF NEW.amount > (SELECT remaining_balance FROM invoice_balances WHERE invoice_id = source.id) THEN
      RAISE EXCEPTION 'Carry-forward amount exceeds the source invoice balance';
    END IF;
  ELSIF NEW.transfer_type = 'RESTORE' THEN
    SELECT * INTO original FROM invoice_balance_transfers WHERE id = NEW.reverses_transfer_id;
    SELECT coalesce(sum(amount), 0)
      INTO active_amount FROM invoice_balance_transfers
      WHERE from_invoice_id = NEW.to_invoice_id AND to_invoice_id = NEW.from_invoice_id
        AND transfer_type IN ('CARRY_FORWARD', 'ADJUSTMENT');
    IF original.id IS NULL OR original.transfer_type <> 'CARRY_FORWARD'
       OR original.from_invoice_id <> NEW.to_invoice_id OR original.to_invoice_id <> NEW.from_invoice_id
       OR active_amount <> NEW.amount THEN
      RAISE EXCEPTION 'Balance restoration must reverse the current carried amount';
    END IF;
    IF source.cancelled_at IS NULL THEN
      RAISE EXCEPTION 'Balance restoration is only allowed when the receiving invoice is cancelled';
    END IF;
  ELSE
    IF source.cancelled_at IS NOT NULL OR target.cancelled_at IS NOT NULL
       OR NOT EXISTS (SELECT 1 FROM invoice_balance_transfers carry
         WHERE carry.from_invoice_id = source.id AND carry.to_invoice_id = target.id
           AND carry.transfer_type = 'CARRY_FORWARD'
           AND NOT EXISTS (SELECT 1 FROM invoice_balance_transfers restore WHERE restore.reverses_transfer_id = carry.id)) THEN
      RAISE EXCEPTION 'Balance adjustments require an active linked invoice pair';
    END IF;
    IF NEW.amount < 0 AND (SELECT remaining_balance FROM invoice_balances WHERE invoice_id = target.id) + NEW.amount < 0
       AND NOT EXISTS (SELECT 1 FROM invoice_balance_transfers carry
         WHERE carry.from_invoice_id = target.id AND carry.transfer_type = 'CARRY_FORWARD'
           AND NOT EXISTS (SELECT 1 FROM invoice_balance_transfers restore WHERE restore.reverses_transfer_id = carry.id)) THEN
      RAISE EXCEPTION 'Invoice correction would exceed the receiving invoice balance';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER validate_invoice_balance_transfer BEFORE INSERT ON invoice_balance_transfers
FOR EACH ROW EXECUTE FUNCTION validate_invoice_balance_transfer();

CREATE FUNCTION protect_invoice_balance_transfers() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Invoice balance transfer history is append-only';
END $$;
CREATE TRIGGER immutable_invoice_balance_transfers BEFORE UPDATE OR DELETE ON invoice_balance_transfers
FOR EACH ROW EXECUTE FUNCTION protect_invoice_balance_transfers();

CREATE OR REPLACE VIEW invoice_totals AS
SELECT i.id AS invoice_id,
  coalesce(lines.subtotal, 0) AS subtotal,
  coalesce(adjustments.refund_total, 0) AS container_refund_total,
  coalesce(lines.subtotal, 0) + coalesce(adjustments.deposit_total, 0) - coalesce(adjustments.refund_total, 0)
    + coalesce(transfers.net_in, 0)
    + CASE WHEN coalesce(rounding.enabled, false) THEN ceil(coalesce(lines.subtotal, 0) + coalesce(adjustments.deposit_total, 0) - coalesce(adjustments.refund_total, 0)
      + coalesce(transfers.net_in, 0)) - (coalesce(lines.subtotal, 0) + coalesce(adjustments.deposit_total, 0) - coalesce(adjustments.refund_total, 0)
      + coalesce(transfers.net_in, 0)) ELSE 0 END AS total_amount,
  coalesce(adjustments.deposit_total, 0) AS container_deposit_total,
  CASE WHEN coalesce(rounding.enabled, false) THEN ceil(coalesce(lines.subtotal, 0) + coalesce(adjustments.deposit_total, 0) - coalesce(adjustments.refund_total, 0)
      + coalesce(transfers.net_in, 0)) - (coalesce(lines.subtotal, 0) + coalesce(adjustments.deposit_total, 0) - coalesce(adjustments.refund_total, 0)
      + coalesce(transfers.net_in, 0)) ELSE 0 END AS round_up_adjustment,
  coalesce(lines.subtotal, 0) + coalesce(adjustments.deposit_total, 0) - coalesce(adjustments.refund_total, 0)
    + CASE WHEN coalesce(rounding.enabled, false) THEN ceil(coalesce(lines.subtotal, 0) + coalesce(adjustments.deposit_total, 0) - coalesce(adjustments.refund_total, 0)
      + coalesce(transfers.net_in, 0)) - (coalesce(lines.subtotal, 0) + coalesce(adjustments.deposit_total, 0) - coalesce(adjustments.refund_total, 0)
      + coalesce(transfers.net_in, 0)) ELSE 0 END AS sales_total_amount,
  coalesce(transfers.net_in, 0) AS previous_balance_total,
  coalesce(transfers.net_out, 0) AS balance_carried_forward
FROM invoices i
LEFT JOIN invoice_round_up_options rounding ON rounding.invoice_id = i.id
LEFT JOIN (SELECT invoice_id, sum(line_total) AS subtotal FROM invoice_items WHERE is_active GROUP BY invoice_id) lines ON lines.invoice_id = i.id
LEFT JOIN (
  SELECT invoice_id,
    sum(refund_total) FILTER (WHERE entry_kind = 'return') AS refund_total,
    sum(refund_total) FILTER (WHERE entry_kind = 'deposit') AS deposit_total
  FROM invoice_container_returns WHERE is_active GROUP BY invoice_id
) adjustments ON adjustments.invoice_id = i.id
LEFT JOIN (
  SELECT invoice_id, sum(net_in) AS net_in, sum(net_out) AS net_out
  FROM (
    SELECT to_invoice_id AS invoice_id,
      CASE WHEN transfer_type = 'RESTORE' THEN -amount ELSE amount END AS net_in,
      0::numeric AS net_out
    FROM invoice_balance_transfers
    UNION ALL SELECT from_invoice_id, 0::numeric,
      CASE WHEN transfer_type = 'RESTORE' THEN -amount ELSE amount END
    FROM invoice_balance_transfers
  ) entries GROUP BY invoice_id
) transfers ON transfers.invoice_id = i.id;

CREATE OR REPLACE VIEW invoice_balances AS
SELECT i.id AS invoice_id, i.customer_id, i.due_date,
  t.subtotal, t.container_refund_total, t.total_amount,
  CASE WHEN i.cancelled_at IS NOT NULL THEN 0 ELSE t.total_amount END AS amount_due,
  coalesce(p.amount, 0) AS payment_applied,
  coalesce(c.amount, 0) AS credit_applied,
  coalesce(p.amount, 0) + coalesce(c.amount, 0) AS amount_paid,
  CASE WHEN i.cancelled_at IS NOT NULL THEN 0
    ELSE t.total_amount - t.balance_carried_forward - coalesce(p.amount, 0) - coalesce(c.amount, 0) END AS remaining_balance,
  t.container_deposit_total, t.round_up_adjustment, coalesce(rounding.enabled, false) AS round_up_enabled,
  t.sales_total_amount, t.previous_balance_total, t.balance_carried_forward
FROM invoices i JOIN invoice_totals t ON t.invoice_id = i.id
LEFT JOIN invoice_round_up_options rounding ON rounding.invoice_id = i.id
LEFT JOIN (SELECT invoice_id, sum(amount_applied) AS amount FROM payment_allocations GROUP BY invoice_id) p ON p.invoice_id = i.id
LEFT JOIN (SELECT invoice_id, sum(amount) AS amount FROM customer_credit_entries WHERE entry_type = 'APPLIED' GROUP BY invoice_id) c ON c.invoice_id = i.id;

CREATE OR REPLACE VIEW invoice_summary AS
SELECT i.*, b.subtotal, b.container_refund_total, b.total_amount, b.amount_due,
 b.payment_applied, b.credit_applied, b.amount_paid, b.remaining_balance,
 CASE WHEN cancelled_at IS NOT NULL THEN 'CANCELLED'
      WHEN delivered_at IS NOT NULL AND remaining_balance = 0 THEN 'COMPLETED'
      ELSE 'PENDING' END AS status,
 CASE WHEN delivered_at IS NOT NULL THEN 'DELIVERED' ELSE 'PENDING' END AS delivery_status,
 CASE WHEN cancelled_at IS NOT NULL THEN 'cancelled'
      WHEN remaining_balance = 0 AND balance_carried_forward > 0 AND amount_paid < total_amount THEN 'transferred'
      WHEN remaining_balance = 0 THEN 'paid'
      WHEN i.due_date < (now() AT TIME ZONE 'Asia/Manila')::date THEN 'overdue' ELSE 'unpaid' END AS balance_status,
 b.container_deposit_total, b.round_up_adjustment, b.round_up_enabled,
 b.sales_total_amount, b.previous_balance_total, b.balance_carried_forward
FROM invoices i JOIN invoice_balances b ON b.invoice_id = i.id;

CREATE OR REPLACE VIEW daily_invoice_summary AS
SELECT (created_at AT TIME ZONE 'Asia/Manila')::date AS business_date,
 coalesce(sum(sales_total_amount) FILTER (WHERE status <> 'CANCELLED'), 0) AS expected_sales,
 coalesce(sum(container_refund_total) FILTER (WHERE status <> 'CANCELLED'), 0) AS container_refunds,
 count(*) FILTER (WHERE status = 'COMPLETED') AS completed_invoices,
 count(*) FILTER (WHERE status = 'PENDING') AS pending_invoices,
 count(*) FILTER (WHERE status = 'CANCELLED') AS cancelled_invoices
FROM invoice_summary GROUP BY 1;
