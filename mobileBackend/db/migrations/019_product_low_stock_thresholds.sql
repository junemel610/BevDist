-- Apply the client's case thresholds to existing catalog records only.
-- Names with no unambiguous catalog match are intentionally left untouched.
WITH thresholds(database_name, threshold_cases) AS (VALUES
  ('Coke Tall 8oz', 30), ('Royal Tall 8oz', 10), ('Sprite Tall 8oz', 10),
  ('Coke Kasalo', 30), ('Royal Kasalo', 5), ('Sprite Kasalo', 5),
  ('Coke 1.5L', 10), ('Royal 1.5L', 3), ('Sprite 1.5L', 3), ('Coke Zero 1.5L', 5),
  ('Coke Mismo', 10), ('Royal Mismo', 5), ('Sprite Mismo', 5),
  ('Wilkins 500mL', 5), ('Wilkins 1L', 5), ('Wilkins 7L', 5),
  ('Mountain Dew 8oz', 20), ('Mountain Dew 12oz', 20), ('Mountain Dew Mega', 10), ('Mountain Dew Neon', 5),
  ('Pepsi 8oz', 5), ('Pepsi Mega', 3), ('Sting', 10), ('Gatorade', 3), ('Tropicana', 5),
  ('7up 7oz', 2), ('Sting Pet', 10), ('RC 8oz', 5), ('Lemon Fruit Soda', 10),
  ('Orange Fruit Soda', 2), ('Root Beer', 10), ('RC Mega', 5),
  ('Summit 350mL', 2), ('Summit 500mL', 5), ('Summit 1L', 5),
  ('Vitamilk', 2), ('Vitachoco', 2), ('Cobra Pet', 2),
  ('San Mig Beer', 5), ('San Mig Light', 5), ('Red Horse 500mL', 20),
  ('Red Horse 1L', 30), ('Stallion', 2), ('San Mig Apple', 2), ('Grande', 10)
)
UPDATE product_case_packs pack
SET low_stock_threshold_cases = thresholds.threshold_cases
FROM products product
JOIN thresholds ON lower(btrim(product.name)) = lower(btrim(thresholds.database_name))
WHERE pack.product_id = product.id
  AND pack.pack_code = 'B'
  AND pack.is_active;
