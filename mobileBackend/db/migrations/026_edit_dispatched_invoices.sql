CREATE OR REPLACE FUNCTION guard_invoice_line() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE inv invoices;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Deactivate invoice lines instead of deleting history'; END IF;
  SELECT * INTO inv FROM invoices WHERE id = NEW.invoice_id FOR UPDATE;
  IF inv.id IS NULL OR inv.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'Cancelled invoices cannot be edited';
  END IF;
  IF inv.delivered_at IS NOT NULL AND current_setting('app.allow_dispatched_invoice_edit', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Dispatched invoice edits must use the invoice correction workflow';
  END IF;
  IF TG_OP = 'UPDATE' AND ((to_jsonb(NEW) - ARRAY['is_active','line_total','refund_total']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['is_active','line_total','refund_total'])
     OR NOT OLD.is_active OR NEW.is_active) THEN
    RAISE EXCEPTION 'Replace a line by deactivating it and inserting a new snapshot';
  END IF;
  RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION reserve_invoice_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.is_active
     AND NOT EXISTS (SELECT 1 FROM invoices WHERE id=NEW.invoice_id AND delivered_at IS NOT NULL) THEN
    INSERT INTO inventory_reservations(invoice_item_id, quantity_cases) VALUES (NEW.id, NEW.quantity_cases);
  ELSIF TG_OP = 'UPDATE' AND NOT NEW.is_active THEN
    UPDATE inventory_reservations SET status = 'RELEASED', closed_at = now() WHERE invoice_item_id = NEW.id AND status = 'ACTIVE';
  END IF;
  RETURN NEW;
END; $$;
