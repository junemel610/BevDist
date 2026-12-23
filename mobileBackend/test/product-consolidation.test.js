const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createPool, transaction } = require('../db/connection');
const { createInvoice, transitionInvoice } = require('../services/invoiceService');
const { receiveSupplierOrder } = require('../services/supplierOrderService');
const { loadAppData } = require('../models/app-data');

test('1.5L consolidation transfers stock and pending reservations and keeps historical labels', async t => {
  const database = `bevdist_consolidation_test_${process.pid}_${Date.now()}`;
  const admin = createPool();
  let pool;
  try {
    await admin.query(`CREATE DATABASE "${database}"`);
    const url = new URL(process.env.DATABASE_URL);
    url.pathname = `/${database}`;
    pool = createPool(url.href);
    const migrationsDirectory = path.join(__dirname, '../db/migrations');
    const migrationNames = (await fs.readdir(migrationsDirectory))
      .filter(name => /^\d+_.*\.sql$/.test(name)).sort();
    for (const name of migrationNames.filter(name => Number(name.slice(0, 3)) <= 28)) {
      const sql = await fs.readFile(path.join(migrationsDirectory, name), 'utf8');
      await transaction(pool, client => client.query(sql));
    }

    const one = async (sql, values = []) => (await pool.query(sql, values)).rows[0];
    const actor = (await one("INSERT INTO app_users(username,password_hash) VALUES ('consolidation-test','hash') RETURNING id")).id;
    const customer = (await one("INSERT INTO customers(name) VALUES ('Consolidation test customer') RETURNING id")).id;
    const supplier = (await one("SELECT id FROM suppliers WHERE name='Coca-Cola'")).id;
    const products = Object.fromEntries((await pool.query(`SELECT id,name FROM products
      WHERE name IN ('Coke 1.5L','Royal 1.5L','Sprite 1.5L','Coke Zero 1.5L')`)).rows.map(row => [row.name, row.id]));
    const stock = async (name, quantity) => pool.query(`INSERT INTO inventory_movements
      (product_id,pack_code,kind,quantity_delta,request_key,reason,created_by)
      VALUES ($1,'B','OPENING',$2,$3,'Consolidation test opening',$4)`,
    [products[name], quantity, randomUUID(), actor]);

    await stock('Coke 1.5L', 10);
    await stock('Royal 1.5L', 4);
    await stock('Sprite 1.5L', 3);
    await stock('Coke Zero 1.5L', 2);

    const pendingId = await createInvoice(pool, {
      customerId: customer, dueDate: '2099-12-31', requestKey: randomUUID(),
      items: [{ productId: products['Royal 1.5L'], packId: 'B', quantity: 1.5 }],
    }, actor);
    const historicalId = await createInvoice(pool, {
      customerId: customer, dueDate: '2099-12-31', requestKey: randomUUID(),
      items: [{ productId: products['Sprite 1.5L'], packId: 'B', quantity: 1 }],
    }, actor);
    await transitionInvoice(pool, historicalId, 'deliver');
    await receiveSupplierOrder(pool, {
      supplierId: supplier, requestKey: randomUUID(), items: [
        { productId: products['Coke Zero 1.5L'], packId: 'B', quantity: 2, unitCost: 712 },
      ],
    }, actor);

    const migration = await fs.readFile(path.join(migrationsDirectory, '029_consolidate_15l_products.sql'), 'utf8');
    await transaction(pool, client => client.query(migration));

    const unified = (await one(`SELECT id FROM products WHERE name='C/R/S/ZXL' AND is_active`)).id;
    const stockRow = await one(`SELECT total_stock_cases,reserved_stock_cases,available_stock_cases
      FROM inventory_stock WHERE product_id=$1 AND pack_code='B'`, [unified]);
    assert.deepEqual(stockRow, { total_stock_cases: '20', reserved_stock_cases: '1.5', available_stock_cases: '18.5' });
    assert.equal((await one(`SELECT product_id FROM invoice_items WHERE invoice_id=$1 AND is_active`, [pendingId])).product_id, unified);
    assert.equal((await one(`SELECT product_name_snapshot FROM invoice_items WHERE invoice_id=$1`, [historicalId])).product_name_snapshot, 'Sprite 1.5L');
    const supplierLine = await one(`SELECT product_name_snapshot,product_id FROM supplier_order_items
      WHERE product_name_snapshot='Coke Zero 1.5L'`);
    assert.equal(supplierLine.product_name_snapshot, 'Coke Zero 1.5L');
    assert.equal(supplierLine.product_id, products['Coke Zero 1.5L']);
    assert.equal((await one(`SELECT count(*) AS count FROM products WHERE id=ANY($1::uuid[]) AND NOT is_active`,
      [[products['Royal 1.5L'], products['Sprite 1.5L'], products['Coke Zero 1.5L']]])).count, '3');
    const appData = await loadAppData(pool);
    assert.equal(appData.products.some(product => product.name === 'C/R/S/ZXL'), true);
    assert.equal(appData.products.some(product => product.name === 'Royal 1.5L'), false);
  } finally {
    if (pool) await pool.end();
    await admin.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin.end();
  }
});

