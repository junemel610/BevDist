-- A split records ordinary receipts atomically, with a durable retry key and receipt order.
CREATE TABLE split_payment_batches (
  request_key uuid PRIMARY KEY,
  customer_id uuid NOT NULL REFERENCES customers(id),
  created_by uuid NOT NULL REFERENCES app_users(id),
  payment_details jsonb NOT NULL CHECK (jsonb_typeof(payment_details) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE split_payment_receipts (
  batch_key uuid NOT NULL REFERENCES split_payment_batches(request_key),
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 3),
  payment_id uuid NOT NULL UNIQUE REFERENCES payments(id),
  PRIMARY KEY (batch_key, position)
);

CREATE TRIGGER immutable_split_payment_batch BEFORE UPDATE OR DELETE ON split_payment_batches
  FOR EACH ROW EXECUTE FUNCTION reject_history_change();
CREATE TRIGGER immutable_split_payment_receipt BEFORE UPDATE OR DELETE ON split_payment_receipts
  FOR EACH ROW EXECUTE FUNCTION reject_history_change();
