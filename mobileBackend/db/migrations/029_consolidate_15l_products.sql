-- Consolidate the four Coca-Cola 1.5L catalog entries into one case item.
-- Historical invoice and supplier order names stay in their immutable snapshots.
DO $$
DECLARE
  target_id uuid;
  matched_count integer;
  actor_id uuid;
  row record;
BEGIN
  SELECT count(DISTINCT p.id)
    INTO matched_count
    FROM products p
    JOIN suppliers s ON s.id = p.supplier_id
    WHERE p.is_active
      AND lower(btrim(s.name)) IN ('coca-cola', 'coca cola')
      AND lower(btrim(p.name)) IN ('coke 1.5l', 'royal 1.5l', 'sprite 1.5l', 'coke zero 1.5l');

  IF matched_count <> 4 THEN
    RAISE EXCEPTION 'Expected four active Coca-Cola 1.5L products; found %', matched_count;
  END IF;

  SELECT p.id INTO target_id
    FROM products p JOIN suppliers s ON s.id = p.supplier_id
    WHERE p.is_active AND lower(btrim(s.name)) IN ('coca-cola', 'coca cola')
      AND lower(btrim(p.name)) = 'coke 1.5l';

  IF EXISTS (
    SELECT 1 FROM products p JOIN suppliers s ON s.id = p.supplier_id
    WHERE p.is_active AND lower(btrim(s.name)) IN ('coca-cola', 'coca cola')
      AND lower(btrim(p.name)) = 'c/r/s/zxl'
  ) THEN
    RAISE EXCEPTION 'C/R/S/ZXL already exists; resolve the duplicate catalog entry before migration';
  END IF;

  IF EXISTS (
    SELECT 1 FROM products p
    WHERE p.id IN (
      SELECT p2.id FROM products p2 JOIN suppliers s ON s.id = p2.supplier_id
      WHERE p2.is_active AND lower(btrim(s.name)) IN ('coca-cola', 'coca cola')
        AND lower(btrim(p2.name)) IN ('coke 1.5l', 'royal 1.5l', 'sprite 1.5l', 'coke zero 1.5l')
    )
    AND NOT EXISTS (
      SELECT 1 FROM product_case_packs pc
      WHERE pc.product_id = p.id AND pc.pack_code = 'B' AND pc.is_active
    )
  ) THEN
    RAISE EXCEPTION 'Every 1.5L product must have an active Case pack before consolidation';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM invoice_items ii
    JOIN invoices i ON i.id = ii.invoice_id
    JOIN products p ON p.id = ii.product_id
    JOIN suppliers s ON s.id = p.supplier_id
    WHERE ii.is_active AND i.delivered_at IS NULL AND i.cancelled_at IS NULL
      AND lower(btrim(s.name)) IN ('coca-cola', 'coca cola')
      AND lower(btrim(p.name)) IN ('coke 1.5l', 'royal 1.5l', 'sprite 1.5l', 'coke zero 1.5l')
    GROUP BY i.id
    HAVING count(DISTINCT ii.case_price_snapshot) > 1
  ) THEN
    RAISE EXCEPTION 'Pending invoice 1.5L lines have different saved prices; reconcile those invoices before consolidation';
  END IF;

  CREATE TEMP TABLE consolidation_source_stock ON COMMIT DROP AS
    SELECT p.id AS product_id, coalesce(st.total_stock_cases, 0) AS total_stock_cases
    FROM products p
    JOIN suppliers s ON s.id = p.supplier_id
    LEFT JOIN inventory_stock st ON st.product_id = p.id AND st.pack_code = 'B'
    WHERE p.is_active
      AND lower(btrim(s.name)) IN ('coca-cola', 'coca cola')
      AND lower(btrim(p.name)) IN ('coke 1.5l', 'royal 1.5l', 'sprite 1.5l', 'coke zero 1.5l');

  CREATE TEMP TABLE consolidation_pending_lines ON COMMIT DROP AS
    SELECT i.id AS invoice_id, sum(ii.quantity_cases) AS quantity_cases,
      min(ii.case_price_snapshot) AS case_price_snapshot
    FROM invoice_items ii
    JOIN invoices i ON i.id = ii.invoice_id
    JOIN products p ON p.id = ii.product_id
    JOIN suppliers s ON s.id = p.supplier_id
    WHERE ii.is_active AND i.delivered_at IS NULL AND i.cancelled_at IS NULL
      AND lower(btrim(s.name)) IN ('coca-cola', 'coca cola')
      AND lower(btrim(p.name)) IN ('coke 1.5l', 'royal 1.5l', 'sprite 1.5l', 'coke zero 1.5l')
    GROUP BY i.id;

  -- Replace active pending lines with one unified line per invoice. Old inactive
  -- snapshots remain in the audit history and reservation triggers release/recreate
  -- reservations against the unified product.
  UPDATE invoice_items ii
    SET is_active = false
    FROM invoices i, products p, suppliers s
    WHERE ii.invoice_id = i.id AND ii.product_id = p.id AND p.supplier_id = s.id
      AND ii.is_active AND i.delivered_at IS NULL AND i.cancelled_at IS NULL
      AND lower(btrim(s.name)) IN ('coca-cola', 'coca cola')
      AND lower(btrim(p.name)) IN ('coke 1.5l', 'royal 1.5l', 'sprite 1.5l', 'coke zero 1.5l');

  INSERT INTO invoice_items(
    invoice_id, product_id, pack_code, product_name_snapshot, pack_label_snapshot,
    units_per_case_snapshot, quantity_cases, case_price_snapshot
  )
  SELECT pending.invoice_id, target_id, 'B', 'C/R/S/ZXL', 'Case', case_type.units_per_case,
    pending.quantity_cases, pending.case_price_snapshot
  FROM consolidation_pending_lines pending
  JOIN case_pack_types case_type ON case_type.code = 'B';

  -- Move the available physical stock from each retired variant into the
  -- canonical product using audited adjustment movements.
  FOR row IN SELECT * FROM consolidation_source_stock WHERE product_id <> target_id ORDER BY product_id LOOP
    IF row.total_stock_cases > 0 THEN
      SELECT created_by INTO actor_id
        FROM inventory_movements
        WHERE product_id = row.product_id AND pack_code = 'B'
        ORDER BY created_at DESC, id DESC LIMIT 1;
      IF actor_id IS NULL THEN
        RAISE EXCEPTION 'Stock exists for a 1.5L product without an inventory actor';
      END IF;
      INSERT INTO inventory_movements(product_id, pack_code, kind, quantity_delta, request_key, reason, created_by)
      VALUES (target_id, 'B', 'ADJUSTMENT', row.total_stock_cases, gen_random_uuid(),
        '1.5L products consolidated as C/R/S/ZXL', actor_id);
      INSERT INTO inventory_movements(product_id, pack_code, kind, quantity_delta, request_key, reason, created_by)
      VALUES (row.product_id, 'B', 'ADJUSTMENT', -row.total_stock_cases, gen_random_uuid(),
        'Stock moved to C/R/S/ZXL during catalog consolidation', actor_id);
    END IF;
  END LOOP;

  UPDATE product_case_packs
    SET low_stock_threshold_cases = 10
    WHERE product_id = target_id AND pack_code = 'B';

  UPDATE products SET name = 'C/R/S/ZXL' WHERE id = target_id;

  UPDATE product_case_packs pc
    SET is_active = false
    FROM products p
    JOIN suppliers s ON s.id = p.supplier_id
    WHERE pc.product_id = p.id AND p.id <> target_id
      AND lower(btrim(s.name)) IN ('coca-cola', 'coca cola')
      AND lower(btrim(p.name)) IN ('royal 1.5l', 'sprite 1.5l', 'coke zero 1.5l');

  UPDATE products p
    SET is_active = false
    FROM suppliers s
    WHERE p.supplier_id = s.id AND p.id <> target_id
      AND lower(btrim(s.name)) IN ('coca-cola', 'coca cola')
      AND lower(btrim(p.name)) IN ('royal 1.5l', 'sprite 1.5l', 'coke zero 1.5l');
END;
$$;

