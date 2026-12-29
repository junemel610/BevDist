const { HttpError } = require('../middleware/errors');
const { createHash } = require('node:crypto');
const { transaction } = require('../db/connection');
const { lockCustomer } = require('./customerLock');
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function addInvoiceLines(client, invoiceId, items, containerReturns, retainedPrices = {}) {
  if (!Array.isArray(items) || !items.length) throw new HttpError(409, 'Invoice needs at least one item');
  if (new Set(items.map(item => item.productId)).size !== items.length) throw new HttpError(400, 'Add each product once per invoice.');
  // Stable pack order prevents conflicting invoices from locking stock in opposite order.
  for (const item of [...items].sort((a, b) => `${a.productId}/${a.packId}`.localeCompare(`${b.productId}/${b.packId}`))) {
    if (item.packId !== 'B') throw new HttpError(400, 'Invoices use the generic case unit.');
    if (!(Number(item.quantity) > 0) || !Number.isInteger(Number(item.quantity) * 2)) {
      throw new HttpError(400, 'Invoice quantities must use half-case increments.');
    }
    // Hold catalog rows until the write commits so archiving cannot race stock changes.
    await client.query('SELECT id FROM products WHERE id=$1 FOR SHARE', [item.productId]);
    const pack = (await client.query(`SELECT pc.case_price,p.whole_cases_only FROM product_case_packs pc
      JOIN products p ON p.id=pc.product_id WHERE pc.product_id=$1 AND pc.pack_code=$2 FOR UPDATE OF pc,p`, [item.productId, item.packId])).rows[0];
    if (!pack) throw new HttpError(404, 'Product case type is missing or archived');
    if (pack.whole_cases_only && !Number.isInteger(Number(item.quantity))) {
      throw new HttpError(400, 'This product must be invoiced in whole cases.');
    }
    const casePrice = retainedPrices[`${item.productId}:${item.packId}`] ?? pack.case_price;
    if (casePrice == null || Number(casePrice) <= 0) throw new HttpError(409, 'Set a selling price for this product before invoicing');
    const result = await client.query(`INSERT INTO invoice_items
      (invoice_id, product_id, pack_code, product_name_snapshot, pack_label_snapshot,
       units_per_case_snapshot, quantity_cases, case_price_snapshot)
      SELECT $1, p.id, pc.pack_code, p.name, ct.label, ct.units_per_case, $4, coalesce($5::numeric,pc.case_price)
      FROM products p JOIN product_case_packs pc ON pc.product_id=p.id JOIN case_pack_types ct ON ct.code=pc.pack_code
      WHERE p.id=$2 AND pc.pack_code=$3 AND p.is_active AND pc.is_active AND ct.is_active`,
    [invoiceId, item.productId, item.packId, item.quantity, retainedPrices[`${item.productId}:${item.packId}`] ?? null]);
    if (!result.rowCount) throw new HttpError(404, 'Product case type is missing or archived');
  }
  for (const entry of containerReturns) {
    await client.query(`INSERT INTO invoice_container_returns
      (invoice_id, return_type_id, label_snapshot, quantity_cases, refund_per_case_snapshot, entry_kind)
      VALUES ($1,$2,$3,$4,$5,$6)`, [invoiceId, entry.returnTypeId || null, entry.type, entry.quantity, entry.amountPerCase ?? entry.refundPerCase, entry.kind || 'return']);
  }
}

async function applyCredit(client, invoiceId, customerId, actorId) {
  const sources = await client.query(`SELECT s.id, s.amount-coalesce(sum(a.amount),0) AS available
    FROM customer_credit_entries s LEFT JOIN customer_credit_entries a ON a.source_credit_entry_id=s.id
    WHERE s.customer_id=$1 AND s.entry_type='ISSUED' GROUP BY s.id
    HAVING s.amount-coalesce(sum(a.amount),0)>0 ORDER BY s.created_at,s.id`, [customerId]);
  for (const source of sources.rows) {
    await client.query(`INSERT INTO customer_credit_entries
      (customer_id,entry_type,amount,source_credit_entry_id,invoice_id,created_by)
      SELECT $1,'APPLIED',least($2::numeric,remaining_balance),$3,$4,$5
      FROM invoice_balances WHERE invoice_id=$4 AND remaining_balance>0`,
    [customerId, source.available, source.id, invoiceId, actorId]);
  }
}

async function carryForwardBalances(client, customerId, targetInvoiceId, actorId) {
  const openInvoices = await client.query(`SELECT i.id, b.remaining_balance
    FROM invoices i JOIN invoice_balances b ON b.invoice_id=i.id
    WHERE i.customer_id=$1 AND i.id<>$2 AND i.delivered_at IS NOT NULL
      AND i.cancelled_at IS NULL AND b.remaining_balance>0
    ORDER BY i.created_at,i.id FOR UPDATE OF i`, [customerId, targetInvoiceId]);
  for (const invoice of openInvoices.rows) {
    await client.query(`INSERT INTO invoice_balance_transfers
      (from_invoice_id,to_invoice_id,amount,transfer_type,created_by)
      VALUES ($1,$2,$3,'CARRY_FORWARD',$4)`, [invoice.id, targetInvoiceId, invoice.remaining_balance, actorId]);
  }
}

async function adjustCarriedBalanceChain(client, sourceInvoiceId, actorId) {
  let sourceId = sourceInvoiceId;
  const visited = new Set();
  while (true) {
    if (visited.has(sourceId)) throw new HttpError(409, 'Invoice balance chain is invalid');
    visited.add(sourceId);
    const sourceBalance = (await client.query(`SELECT total_amount,amount_paid
      FROM invoice_balances WHERE invoice_id=$1`, [sourceId])).rows[0];
    if (!sourceBalance) throw new HttpError(404, 'Invoice balance not found');
    const outgoing = (await client.query(`SELECT carry.to_invoice_id,
        sum(CASE WHEN transfer.transfer_type IN ('CARRY_FORWARD','ADJUSTMENT') THEN transfer.amount ELSE 0 END) AS carried_amount
      FROM invoice_balance_transfers carry
      JOIN invoice_balance_transfers transfer
        ON transfer.from_invoice_id=carry.from_invoice_id AND transfer.to_invoice_id=carry.to_invoice_id
      WHERE carry.from_invoice_id=$1 AND carry.transfer_type='CARRY_FORWARD'
        AND NOT EXISTS (SELECT 1 FROM invoice_balance_transfers restore WHERE restore.reverses_transfer_id=carry.id)
      GROUP BY carry.to_invoice_id ORDER BY carry.to_invoice_id LIMIT 1`, [sourceId])).rows[0];
    if (!outgoing) return;
    const desiredCarry = Number(sourceBalance.total_amount) - Number(sourceBalance.amount_paid);
    if (desiredCarry < 0) throw new HttpError(409, 'The corrected invoice total is below its recorded payments. Adjust the payment first.');
    const delta = Math.round((desiredCarry - Number(outgoing.carried_amount)) * 100) / 100;
    if (!delta) return;
    await client.query(`INSERT INTO invoice_balance_transfers
      (from_invoice_id,to_invoice_id,amount,transfer_type,created_by)
      VALUES ($1,$2,$3,'ADJUSTMENT',$4)`, [sourceId, outgoing.to_invoice_id, delta, actorId]);
    sourceId = outgoing.to_invoice_id;
  }
}

async function createInvoice(pool, input, actorId) {
  const { customerId, items, containerReturns = [], dueDate, requestKey } = input;
  const requestHash = hash([customerId, items, containerReturns, dueDate, true, actorId]);
  return transaction(pool, async client => {
    await lockCustomer(client, customerId);
    const old = (await client.query('SELECT id,request_hash FROM invoices WHERE request_key=$1', [requestKey])).rows[0];
    if (old) {
      if (old.request_hash !== requestHash) throw new HttpError(409, 'Request key reused with different invoice');
      return old.id;
    }
    const result = await client.query(`INSERT INTO invoices
      (customer_id, customer_name_snapshot, customer_contact_snapshot, customer_address_snapshot, due_date, created_by, request_key, request_hash)
      SELECT id,name,contact,address,$2,$3,$4,$5 FROM customers WHERE id=$1 RETURNING id`,
    [customerId, dueDate, actorId, requestKey, requestHash]);
    const id = result.rows[0].id;
    await client.query('INSERT INTO invoice_round_up_options(invoice_id,enabled) VALUES ($1,true)', [id]);
    await addInvoiceLines(client, id, items, containerReturns);
    await carryForwardBalances(client, customerId, id, actorId);
    await applyCredit(client, id, customerId, actorId);
    return id;
  });
}

async function editInvoice(pool, invoiceId, { items, containerReturns }, actorId = null) {
  return transaction(pool, async client => {
    const invoice = (await client.query('SELECT customer_id, delivered_at, cancelled_at, created_by FROM invoices WHERE id=$1', [invoiceId])).rows[0];
    if (!invoice) throw new HttpError(404, 'Invoice not found');
    if (invoice.cancelled_at) throw new HttpError(409, 'Cancelled invoices cannot be edited');
    await lockCustomer(client, invoice.customer_id);
    await client.query('SELECT id FROM invoices WHERE id=$1 FOR UPDATE', [invoiceId]);
    const previous = (await client.query(`SELECT product_id,pack_code,
      sum(quantity_cases * case_price_snapshot) / nullif(sum(quantity_cases),0) AS case_price_snapshot
      FROM invoice_items WHERE invoice_id=$1 AND is_active GROUP BY product_id,pack_code`, [invoiceId])).rows;
    const oldRows = (await client.query(`SELECT product_id,pack_code,sum(quantity_cases) AS quantity
      FROM invoice_items WHERE invoice_id=$1 AND is_active GROUP BY product_id,pack_code`, [invoiceId])).rows;
    const previousQuantities = new Map(oldRows.map(row => [`${row.product_id}:${row.pack_code}`, Number(row.quantity)]));
    const retainedPrices = Object.fromEntries(previous.map(row => [`${row.product_id}:${row.pack_code}`, row.case_price_snapshot]));
    const currentReturns = (await client.query('SELECT * FROM invoice_container_returns WHERE invoice_id=$1 AND is_active', [invoiceId])).rows;
    const returns = containerReturns ?? currentReturns.map(row => ({
      returnTypeId: row.return_type_id, type: row.label_snapshot, quantity: row.quantity_cases,
      amountPerCase: row.refund_per_case_snapshot, kind: row.entry_kind,
    }));
    if (invoice.delivered_at) await client.query("SELECT set_config('app.allow_dispatched_invoice_edit','on',true)");
    await client.query('UPDATE invoice_items SET is_active=false WHERE invoice_id=$1 AND is_active', [invoiceId]);
    await client.query('UPDATE invoice_container_returns SET is_active=false WHERE invoice_id=$1 AND is_active', [invoiceId]);
    await addInvoiceLines(client, invoiceId, items, returns, retainedPrices);
    if (invoice.delivered_at) {
      const nextQuantities = new Map(items.map(item => [`${item.productId}:${item.packId}`, Number(item.quantity)]));
      const keys = [...new Set([...previousQuantities.keys(), ...nextQuantities.keys()])].sort();
      for (const key of keys) {
        const delta = (previousQuantities.get(key) || 0) - (nextQuantities.get(key) || 0);
        if (!delta) continue;
        const [productId, packId] = key.split(':');
        await client.query(`INSERT INTO inventory_movements(product_id,pack_code,kind,quantity_delta,request_key,reason,created_by)
          VALUES ($1,$2,'ADJUSTMENT',$3,$4,$5,$6)`, [productId, packId, delta, require('node:crypto').randomUUID(), `Dispatched invoice ${invoiceId} correction`, actorId || invoice.created_by]);
      }
      await adjustCarriedBalanceChain(client, invoiceId, actorId || invoice.created_by);
    }
    return invoiceId;
  });
}

async function transitionInvoice(pool, invoiceId, action, reason = '') {
  if (!['deliver', 'cancel'].includes(action)) throw new HttpError(409, 'Invalid invoice action');
  return transaction(pool, async client => {
    const invoice = (await client.query('SELECT customer_id FROM invoices WHERE id=$1', [invoiceId])).rows[0];
    if (!invoice) throw new HttpError(404, 'Invoice not found');
    await lockCustomer(client, invoice.customer_id);
    const current = (await client.query('SELECT * FROM invoices WHERE id=$1 FOR UPDATE', [invoiceId])).rows[0];
    if (action === 'deliver' && current.delivered_at) return invoiceId;
    if (action === 'cancel' && current.cancelled_at) return invoiceId;
    if (action === 'deliver') await client.query('UPDATE invoices SET delivered_at=now() WHERE id=$1', [invoiceId]);
    else {
      const downstream = await client.query(`SELECT carry.to_invoice_id
        FROM invoice_balance_transfers carry
        JOIN invoice_balance_transfers entry
          ON entry.from_invoice_id=carry.from_invoice_id AND entry.to_invoice_id=carry.to_invoice_id
        WHERE carry.from_invoice_id=$1 AND carry.transfer_type='CARRY_FORWARD'
          AND NOT EXISTS (SELECT 1 FROM invoice_balance_transfers restore WHERE restore.reverses_transfer_id=carry.id)
        GROUP BY carry.to_invoice_id
        HAVING sum(CASE WHEN entry.transfer_type IN ('CARRY_FORWARD','ADJUSTMENT') THEN entry.amount ELSE 0 END)>0
        LIMIT 1`, [invoiceId]);
      if (downstream.rowCount) throw new HttpError(409, 'This invoice balance was carried forward. Cancel the latest linked invoice first.');
      await client.query('UPDATE invoices SET cancelled_at=now(),cancellation_reason=$2 WHERE id=$1', [invoiceId, reason]);
      const incoming = await client.query(`SELECT carry.id,carry.from_invoice_id,
          sum(CASE WHEN entry.transfer_type IN ('CARRY_FORWARD','ADJUSTMENT') THEN entry.amount ELSE 0 END) AS amount
        FROM invoice_balance_transfers carry
        JOIN invoice_balance_transfers entry
          ON entry.from_invoice_id=carry.from_invoice_id AND entry.to_invoice_id=carry.to_invoice_id
        WHERE carry.to_invoice_id=$1 AND carry.transfer_type='CARRY_FORWARD'
          AND NOT EXISTS (SELECT 1 FROM invoice_balance_transfers restore WHERE restore.reverses_transfer_id=carry.id)
        GROUP BY carry.id,carry.from_invoice_id ORDER BY carry.id`, [invoiceId]);
      for (const transfer of incoming.rows) {
        if (Number(transfer.amount) <= 0) continue;
        await client.query(`INSERT INTO invoice_balance_transfers
          (from_invoice_id,to_invoice_id,amount,transfer_type,reverses_transfer_id,created_by)
          VALUES ($1,$2,$3,'RESTORE',$4,$5)`, [invoiceId, transfer.from_invoice_id, transfer.amount, transfer.id, current.created_by]);
      }
    }
    return invoiceId;
  });
}


async function markInvoicePrinted(pool, invoiceId) {
  const result = await pool.query(`INSERT INTO invoice_print_status (invoice_id, printed)
    SELECT id, true FROM invoices WHERE id = $1
    ON CONFLICT (invoice_id) DO UPDATE SET printed = true RETURNING invoice_id`, [invoiceId]);
  if (!result.rowCount) throw new HttpError(404, 'Invoice not found');
  return result.rows[0].invoice_id;
}

module.exports = { createInvoice, editInvoice, transitionInvoice, markInvoicePrinted };
