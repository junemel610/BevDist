-- Printing metadata remains independent of immutable invoice and financial history.
CREATE TABLE invoice_print_status (
  invoice_id uuid PRIMARY KEY REFERENCES invoices(id),
  printed boolean NOT NULL DEFAULT false
);
