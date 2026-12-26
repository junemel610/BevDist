// Additive, repeatable fixtures for manually testing invoice ordering and filters.
// Run from mobileBackend with npm run db:seed:dev. Never use on the Surface.
const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
const { createHash } = require('node:crypto');
const { createPool } = require('../db/connection');
const { saveCustomer, saveProduct } = require('../services/catalogService');
const { createInvoice, transitionInvoice } = require('../services/invoiceService');
const { recordPayment } = require('../services/paymentService');

const PREFIX = '[DEV SEED]';
const suppliers = ['Coca-Cola', 'Pepsi', 'Asia Brewery', 'ARC Product', 'San Miguel', 'Magnolia Product'];
function requestKey(label) {
  const hex = createHash('sha256').update(`bevdist-dev-seed-v1:${label}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function main() {
  const target = new URL(process.env.DATABASE_URL);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)
    || decodeURIComponent(target.pathname.slice(1)) !== 'bevdist_dev_generic'
    || process.env.NODE_ENV === 'production') {
    throw new Error('Seed is restricted to the local bevdist_dev_generic development database.');
  }
  const pool = createPool();
  let lock;
  try {
    lock = await pool.connect();
    await lock.query('SELECT pg_advisory_lock(68743126)');
    const actor = (await pool.query('SELECT id FROM app_users WHERE is_active ORDER BY created_at,id LIMIT 1')).rows[0];
    if (!actor) throw new Error('Create a local POS login with npm run user:create first.');
    const dueDate = (await pool.query("SELECT to_char(current_date + 30, 'YYYY-MM-DD') AS due")).rows[0].due;
    const products = [];
    for (const [index, supplierName] of suppliers.entries()) {
      for (const variant of ['Sample A', 'Sample B']) {
        const name = `${PREFIX} ${supplierName} ${variant}`;
        let product = (await pool.query(`SELECT p.id FROM products p JOIN suppliers s ON s.id=p.supplier_id
          WHERE p.name=$1 AND s.name=$2 AND p.is_active`, [name, supplierName])).rows[0];
        if (!product) {
          product = await saveProduct(pool, null, {
            name, supplierName, stockReason: 'Development demo opening stock',
            packs: [{ packId: 'B', casePrice: 200 + index * 25, supplierCostPerCase: 150 + index * 25, totalStock: 100, lowStockThreshold: 10 }],
          }, actor.id);
        }
        products.push(product);
      }
    }
    const scenarios = [
      { name: 'Unpaid - Not Dispatched' },
      { name: 'Unpaid - Dispatched', dispatch: true },
      { name: 'Partial - Dispatched', dispatch: true, payment: 'partial' },
      { name: 'Paid - Dispatched', dispatch: true, payment: 'full' },
      { name: 'Cancelled', cancel: true },
      { name: 'Carry Forward', carry: true, dispatch: true },
    ];
    let created = 0;
    let skipped = 0;
    // Deliberately mixed suppliers; each invoice includes all six suppliers.
    const mixed = [11, 4, 0, 8, 2, 6, 1, 10, 7, 3, 9, 5];
    const items = mixed.map((index, position) => ({ productId: products[index].id, packId: 'B', quantity: position % 2 ? 1 : 2 }));
    for (const scenario of scenarios) {
      const key = requestKey(scenario.name);
      const existing = (await pool.query('SELECT id FROM invoices WHERE request_key=$1', [key])).rows[0];
      if (existing) { skipped += 1; continue; }
      const name = `${PREFIX} ${scenario.name}`;
      let customer = (await pool.query('SELECT id FROM customers WHERE name=$1 AND is_active', [name])).rows[0];
      if (!customer) customer = await saveCustomer(pool, null, { name, address: 'Demo customer for local development', contact: '' });
      const id = await createInvoice(pool, { customerId: customer.id, items, containerReturns: [], dueDate, requestKey: key }, actor.id);
      if (scenario.dispatch) await transitionInvoice(pool, id, 'deliver');
      if (scenario.cancel) await transitionInvoice(pool, id, 'cancel', 'Development cancelled invoice example');
      if (scenario.payment) {
        const balance = (await pool.query('SELECT remaining_balance FROM invoice_balances WHERE invoice_id=$1', [id])).rows[0];
        const due = Number(balance.remaining_balance);
        await recordPayment(pool, {
          customerId: customer.id, method: 'Cash', amountReceived: scenario.payment === 'full' ? due : Math.floor(due / 2),
          requestKey: requestKey(`payment:${scenario.name}`),
        }, actor.id);
      }
      created += 1;
    }
    // A second invoice for this customer demonstrates carried balances. Creating
    // it through the service carries the earlier dispatched balance automatically.
    const carryCustomer = (await pool.query('SELECT id FROM customers WHERE name=$1 AND is_active', [`${PREFIX} Carry Forward`])).rows[0];
    const carryKey = requestKey('Carry Forward - New Invoice');
    if (!(await pool.query('SELECT id FROM invoices WHERE request_key=$1', [carryKey])).rowCount) {
      await createInvoice(pool, { customerId: carryCustomer.id, items, containerReturns: [], dueDate, requestKey: carryKey }, actor.id);
      created += 1;
    } else skipped += 1;
    const result = await pool.query(`SELECT c.name AS scenario, i.invoice_number,
      CASE WHEN i.cancelled_at IS NOT NULL THEN 'cancelled'
        WHEN b.remaining_balance=0 AND b.balance_carried_forward>0 AND b.amount_paid<b.total_amount THEN 'carried'
        WHEN b.remaining_balance=0 THEN 'paid'
        WHEN b.amount_paid>0 THEN 'partial' ELSE 'unpaid' END AS payment_status,
      CASE WHEN i.delivered_at IS NULL THEN 'not dispatched' ELSE 'dispatched' END AS dispatch_status
      FROM invoices i JOIN customers c ON c.id=i.customer_id JOIN invoice_balances b ON b.invoice_id=i.id
      WHERE i.request_key=ANY($1::uuid[]) ORDER BY c.name,i.created_at`,
    [[...scenarios.map(scenario => requestKey(scenario.name)), carryKey]]);
    console.log(`Development seed complete in bevdist_dev_generic: ${created} invoices created, ${skipped} existing examples kept.`);
    console.table(result.rows);
    console.log('Demo products and customers start with [DEV SEED]. Existing business records and login credentials were retained.');
  } finally {
    if (lock) {
      try { await lock.query('SELECT pg_advisory_unlock(68743126)'); }
      finally { lock.release(); }
    }
    await pool.end();
  }
}

main().catch(error => {
  console.error(`Development seed failed: ${error.code || error.message}`);
  console.error('No reset was performed. Some examples may already exist; existing examples are skipped on rerun.');
  process.exitCode = 1;
});
