ALTER TABLE products
  ADD COLUMN whole_cases_only boolean NOT NULL DEFAULT false;

WITH whole_case_products(supplier_name, product_name) AS (VALUES
  ('Coca-Cola', 'Coke Mismo'),
  ('Coca-Cola', 'Royal Mismo'),
  ('Coca-Cola', 'Sprite Mismo'),
  ('Pepsi', 'Mountain Dew Neon'),
  ('Pepsi', 'Sting Pet'),
  ('San Miguel', 'Red Horse 500mL'),
  ('San Miguel', 'Red Horse 1L'),
  ('San Miguel', 'Super Strong'),
  ('Coca-Cola', 'Wilkins 500mL'),
  ('Coca-Cola', 'Wilkins 1L'),
  ('Coca-Cola', 'Wilkins 7L'),
  ('Asia Brewery', 'Summit 350mL'),
  ('Asia Brewery', 'Summit 500mL'),
  ('Asia Brewery', 'Summit 1L')
)
UPDATE products product
SET whole_cases_only = true
FROM suppliers supplier, whole_case_products target
WHERE product.supplier_id = supplier.id
  AND (
    lower(btrim(supplier.name)) = lower(btrim(target.supplier_name))
    OR (target.supplier_name = 'Coca-Cola' AND lower(btrim(supplier.name)) = 'coca cola')
  )
  AND lower(btrim(product.name)) = lower(btrim(target.product_name));
