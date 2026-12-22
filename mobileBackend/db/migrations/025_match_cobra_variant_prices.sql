-- Green and Red inherit the current saved price pair from Cobra Yellow.
UPDATE product_case_packs target_pack
SET case_price = yellow_pack.case_price,
    supplier_cost_per_case = yellow_pack.supplier_cost_per_case
FROM products target_product
JOIN suppliers supplier ON supplier.id = target_product.supplier_id
JOIN products yellow_product ON yellow_product.supplier_id = supplier.id
  AND lower(btrim(yellow_product.name)) = lower(btrim('Cobra Yellow'))
JOIN product_case_packs yellow_pack ON yellow_pack.product_id = yellow_product.id
  AND yellow_pack.pack_code = 'B' AND yellow_pack.is_active
WHERE lower(btrim(supplier.name)) = lower(btrim('Asia Brewery'))
  AND lower(btrim(target_product.name)) IN (lower(btrim('Cobra Green')), lower(btrim('Cobra Red')))
  AND target_pack.product_id = target_product.id
  AND target_pack.pack_code = 'B' AND target_pack.is_active;
