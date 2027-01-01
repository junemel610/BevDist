-- Enable the existing whole-case rules for Cobra Pet without changing stock or history.
UPDATE products product
SET whole_cases_only = true
FROM suppliers supplier
WHERE product.supplier_id = supplier.id
  AND lower(btrim(supplier.name)) = 'asia brewery'
  AND lower(btrim(product.name)) = 'cobra pet';
