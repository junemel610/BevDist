ALTER TABLE products
  ADD COLUMN stock_status_override text
  CHECK (stock_status_override IS NULL OR stock_status_override IN ('healthy', 'low', 'out'));
