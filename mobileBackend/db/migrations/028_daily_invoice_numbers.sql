-- Daily invoice sequence. Historical invoice numbers remain unchanged.
CREATE TABLE invoice_daily_number_counters (
  business_date date PRIMARY KEY,
  last_number integer NOT NULL CHECK (last_number BETWEEN 1 AND 9999)
);

CREATE FUNCTION next_daily_invoice_number(p_at timestamptz DEFAULT clock_timestamp())
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  business_day date := (p_at AT TIME ZONE 'Asia/Manila')::date;
  day_key text := to_char((p_at AT TIME ZONE 'Asia/Manila')::date, 'YYYYMMDD');
  highest_existing integer;
  next_number integer;
BEGIN
  SELECT coalesce(max(split_part(invoice_number, '-', 3)::integer), 0)
    INTO highest_existing
    FROM invoices
    WHERE invoice_number ~ ('^INV-' || day_key || '-[0-9]{4}$');
  IF highest_existing >= 9999 THEN
    RAISE EXCEPTION 'Daily invoice number limit reached for %', day_key USING ERRCODE = '22003';
  END IF;

  INSERT INTO invoice_daily_number_counters(business_date, last_number)
  VALUES (
    business_day,
    highest_existing + 1
  )
  ON CONFLICT (business_date) DO UPDATE
    SET last_number = invoice_daily_number_counters.last_number + 1
    WHERE invoice_daily_number_counters.last_number < 9999
  RETURNING last_number INTO next_number;

  IF next_number IS NULL THEN
    RAISE EXCEPTION 'Daily invoice number limit reached for %', day_key USING ERRCODE = '22003';
  END IF;

  RETURN 'INV-' || day_key || '-' || lpad(next_number::text, 4, '0');
END;
$$;

ALTER TABLE invoices ALTER COLUMN invoice_number
  SET DEFAULT next_daily_invoice_number();

