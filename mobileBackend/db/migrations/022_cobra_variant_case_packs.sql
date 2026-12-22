-- Migration 020 introduced these catalog identities. Ensure each has its active
-- generic case pack; adding products and packs in one data-modifying CTE can
-- miss the newly inserted rows because the SELECT uses the statement snapshot.
WITH products_to_pack(supplier_name, product_name, threshold_cases) AS (VALUES
  ('Asia Brewery', 'Cobra Yellow', 10),
  ('Asia Brewery', 'Cobra Green', 5),
  ('Asia Brewery', 'Cobra Red', 2),
  ('San Miguel', 'Super Strong', 2)
)
INSERT INTO product_case_packs(product_id, pack_code, case_price)
SELECT product.id, 'B', NULL
FROM products_to_pack target
JOIN suppliers supplier ON lower(btrim(supplier.name)) = lower(btrim(target.supplier_name))
JOIN products product ON product.supplier_id = supplier.id
  AND lower(btrim(product.name)) = lower(btrim(target.product_name))
ON CONFLICT (product_id, pack_code) DO UPDATE SET is_active = true;

WITH products_to_pack(supplier_name, product_name, threshold_cases) AS (VALUES
  ('Asia Brewery', 'Cobra Yellow', 10),
  ('Asia Brewery', 'Cobra Green', 5),
  ('Asia Brewery', 'Cobra Red', 2),
  ('San Miguel', 'Super Strong', 2)
)
UPDATE product_case_packs pack
SET low_stock_threshold_cases = target.threshold_cases
FROM products_to_pack target
JOIN suppliers supplier ON lower(btrim(supplier.name)) = lower(btrim(target.supplier_name))
JOIN products product ON product.supplier_id = supplier.id
  AND lower(btrim(product.name)) = lower(btrim(target.product_name))
WHERE pack.product_id = product.id AND pack.pack_code = 'B';
