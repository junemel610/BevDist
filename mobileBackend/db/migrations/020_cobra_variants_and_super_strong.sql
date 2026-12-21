-- Give the existing generic Cobra catalog record its requested Yellow name.
UPDATE products product
SET name = 'Cobra Yellow'
FROM suppliers supplier
WHERE supplier.id = product.supplier_id
  AND lower(btrim(supplier.name)) = lower(btrim('Asia Brewery'))
  AND lower(btrim(product.name)) = lower(btrim('Cobra'))
  AND NOT EXISTS (
    SELECT 1 FROM products existing
    WHERE existing.supplier_id = product.supplier_id
      AND lower(btrim(existing.name)) = lower(btrim('Cobra Yellow'))
  );

-- Add only catalog identities. Prices and physical stock remain unset/zero.
WITH additions(supplier_name, product_name, threshold_cases) AS (VALUES
  ('Asia Brewery', 'Cobra Yellow', 10),
  ('Asia Brewery', 'Cobra Green', 5),
  ('Asia Brewery', 'Cobra Red', 2),
  ('San Miguel', 'Super Strong', 2)
), inserted_products AS (
  INSERT INTO products(name, supplier_id)
  SELECT additions.product_name, supplier.id
  FROM additions
  JOIN suppliers supplier ON lower(btrim(supplier.name)) = lower(btrim(additions.supplier_name))
  WHERE NOT EXISTS (
    SELECT 1 FROM products existing
    WHERE existing.supplier_id = supplier.id
      AND lower(btrim(existing.name)) = lower(btrim(additions.product_name))
  )
  RETURNING id, supplier_id
)
INSERT INTO product_case_packs(product_id, pack_code, case_price)
SELECT product.id, 'B', NULL
FROM products product
JOIN suppliers supplier ON supplier.id = product.supplier_id
JOIN additions ON lower(btrim(additions.product_name)) = lower(btrim(product.name))
  AND lower(btrim(additions.supplier_name)) = lower(btrim(supplier.name))
ON CONFLICT (product_id, pack_code) DO UPDATE SET is_active = true;

WITH thresholds(supplier_name, product_name, threshold_cases) AS (VALUES
  ('Asia Brewery', 'Cobra Yellow', 10),
  ('Asia Brewery', 'Cobra Green', 5),
  ('Asia Brewery', 'Cobra Red', 2),
  ('San Miguel', 'Super Strong', 2)
)
UPDATE product_case_packs pack
SET low_stock_threshold_cases = thresholds.threshold_cases
FROM products product
JOIN suppliers supplier ON supplier.id = product.supplier_id
JOIN thresholds ON lower(btrim(thresholds.supplier_name)) = lower(btrim(supplier.name))
  AND lower(btrim(thresholds.product_name)) = lower(btrim(product.name))
WHERE pack.product_id = product.id AND pack.pack_code = 'B';
