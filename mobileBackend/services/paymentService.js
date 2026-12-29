const { randomUUID } = require('node:crypto');
const { HttpError } = require('../middleware/errors');
const { transaction } = require('../db/connection');
const { lockCustomer } = require('./customerLock');
const METHODS = { Cash: 'CASH', GCash: 'GCASH', 'Bank Transfer': 'BANK_TRANSFER' };

async function recordPayment(pool, { customerId, method, amountReceived, requestKey, reference = null }, actorId) {
  const dbMethod = METHODS[method];
  if (!dbMethod) throw new HttpError(409, 'Unknown payment method');
  return transaction(pool, async client => {
    await lockCustomer(client, customerId);
    const old = (await client.query(`SELECT id, customer_id=$2 AND method=$3 AND received_amount=$4::numeric
      AND reference IS NOT DISTINCT FROM $5::text AND created_by=$6 AS matches FROM payments WHERE request_key=$1`,
    [requestKey, customerId, dbMethod, amountReceived, reference, actorId])).rows[0];
    if (old) {
      if (!old.matches) throw new HttpError(409, 'Request key reused with different payment');
      return old.id;
    }
    await requireEligibleInvoice(client, customerId);
    return insertReceiptAndAllocate(client, { customerId, dbMethod, amountReceived, requestKey, reference }, actorId);
  });
}

async function requireEligibleInvoice(client, customerId) {
  const eligible = await client.query(`SELECT i.id FROM invoices i JOIN invoice_balances b ON b.invoice_id=i.id
    WHERE i.customer_id=$1 AND i.cancelled_at IS NULL AND i.delivered_at IS NOT NULL AND b.remaining_balance>0 LIMIT 1`, [customerId]);
  if (!eligible.rowCount) throw new HttpError(409, 'Dispatch an invoice before recording payment.');
}

async function insertReceiptAndAllocate(client, { customerId, dbMethod, amountReceived, requestKey, reference = null }, actorId) {
  const payment = (await client.query(`INSERT INTO payments(customer_id,method,received_amount,request_key,reference,created_by)
    VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [customerId, dbMethod, amountReceived, requestKey, reference, actorId])).rows[0];
  const invoices = await client.query(`SELECT i.id FROM invoices i JOIN invoice_balances b ON b.invoice_id=i.id
    WHERE i.customer_id=$1 AND i.cancelled_at IS NULL AND i.delivered_at IS NOT NULL AND b.remaining_balance>0 ORDER BY i.created_at,i.id FOR UPDATE OF i`, [customerId]);
  let order = 0;
  for (const invoice of invoices.rows) {
    await client.query(`INSERT INTO payment_allocations(payment_id,invoice_id,amount_applied,allocation_order)
      SELECT $1,$2,least(b.remaining_balance,p.received_amount-coalesce(a.applied,0)),$3
      FROM payments p CROSS JOIN invoice_balances b LEFT JOIN
        (SELECT payment_id,sum(amount_applied) AS applied FROM payment_allocations GROUP BY payment_id) a ON a.payment_id=p.id
      WHERE p.id=$1 AND b.invoice_id=$2 AND p.received_amount-coalesce(a.applied,0)>0`, [payment.id, invoice.id, ++order]);
  }
  await client.query(`INSERT INTO customer_credit_entries(customer_id,entry_type,amount,source_payment_id,created_by)
    SELECT p.customer_id,'ISSUED',p.received_amount-coalesce(a.applied,0),p.id,$2
    FROM payments p LEFT JOIN (SELECT payment_id,sum(amount_applied) AS applied FROM payment_allocations GROUP BY payment_id) a ON a.payment_id=p.id
    WHERE p.id=$1 AND p.received_amount-coalesce(a.applied,0)>0`, [payment.id, actorId]);
  return payment.id;
}

// A split is one transaction but every method remains a normal immutable receipt.
async function recordSplitPayment(pool, { customerId, requestKey, payments }, actorId) {
  const methods = Object.keys(METHODS);
  if (!Array.isArray(payments) || payments.length < 2 || payments.length > 3
    || new Set(payments.map(p => p?.method)).size !== payments.length
    || payments.some(p => !methods.includes(p?.method) || !/^\d+(\.\d{1,2})?$/.test(String(p.amountReceived))
      || Number(p.amountReceived) <= 0 || Number(p.amountReceived) > 9999999999.99)) {
    throw new HttpError(400, 'Provide two or three distinct positive payment amounts');
  }
  const details = payments.map(p => ({ method: p.method, amountReceived: Number(p.amountReceived).toFixed(2) }))
    .sort((a, b) => methods.indexOf(a.method) - methods.indexOf(b.method));
  if (details.reduce((sum, p) => sum + Math.round(Number(p.amountReceived) * 100), 0) > 999999999999) {
    throw new HttpError(400, 'Combined payment exceeds the maximum amount');
  }
  return transaction(pool, async client => {
    await lockCustomer(client, customerId);
    const params = [requestKey, customerId, actorId, JSON.stringify(details)];
    const claimed = await client.query(`INSERT INTO split_payment_batches(request_key,customer_id,created_by,payment_details)
      VALUES ($1,$2,$3,$4::jsonb) ON CONFLICT (request_key) DO NOTHING RETURNING request_key`, params);
    if (!claimed.rowCount) {
      const old = (await client.query(`SELECT customer_id=$2 AND created_by=$3 AND payment_details=$4::jsonb AS matches
        FROM split_payment_batches WHERE request_key=$1`, params)).rows[0];
      if (!old?.matches) throw new HttpError(409, 'Request key reused with different split payment');
      return (await client.query('SELECT payment_id FROM split_payment_receipts WHERE batch_key=$1 ORDER BY position', [requestKey])).rows.map(r => r.payment_id);
    }
    await requireEligibleInvoice(client, customerId);
    const ids = [];
    for (const detail of details) {
      const id = await insertReceiptAndAllocate(client, {
        customerId, dbMethod: METHODS[detail.method], amountReceived: detail.amountReceived, requestKey: randomUUID(),
      }, actorId);
      ids.push(id);
      await client.query('INSERT INTO split_payment_receipts(batch_key,position,payment_id) VALUES ($1,$2,$3)', [requestKey, ids.length, id]);
    }
    return ids;
  });
}

module.exports = { recordPayment, recordSplitPayment };
