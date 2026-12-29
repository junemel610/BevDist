const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { splitPaymentBody } = require('../middleware/validate');
const { recordSplitPayment } = require('../services/paymentService');

const input = () => ({
  customerId: randomUUID(), requestKey: randomUUID(),
  payments: [{ method: 'Bank Transfer', amountReceived: 30 }, { method: 'Cash', amountReceived: 40 }],
});

test('split request validation rejects duplicates, unsupported methods, invalid amounts and excessive totals', () => {
  const body = input();
  const validate = payments => {
    let error;
    splitPaymentBody({ body: { ...body, payments } }, null, value => { error = value; });
    return error;
  };
  assert.equal(validate(body.payments), undefined);
  for (const payments of [
    [body.payments[0]], [body.payments[0], body.payments[0]],
    [{ method: 'GCash', amountReceived: 0 }, body.payments[0]],
    [{ method: 'GCash', amountReceived: 1.001 }, body.payments[0]],
    [{ method: 'Other', amountReceived: 1 }, body.payments[0]],
    [{ method: 'GCash', amountReceived: 9999999999.99 }, body.payments[0]],
  ]) assert.equal(validate(payments).status, 400);
});

function mockPool({ failSecond = false, replay = false, matches = true } = {}) {
  const calls = [];
  const receiptIds = [randomUUID(), randomUUID()];
  let inserted = 0;
  const client = {
    release() { calls.push(['release']); },
    async query(sql, params) {
      calls.push([sql, params]);
      if (sql.startsWith('SELECT id FROM customers')) return { rowCount: 1 };
      if (sql.startsWith('INSERT INTO split_payment_batches')) return { rowCount: replay ? 0 : 1 };
      if (sql.startsWith('SELECT customer_id=')) return { rows: [{ matches }] };
      if (sql.startsWith('SELECT payment_id FROM split_payment_receipts')) return { rows: receiptIds.map(payment_id => ({ payment_id })) };
      if (sql.startsWith('SELECT i.id FROM invoices')) return { rowCount: 1, rows: [] };
      if (sql.startsWith('INSERT INTO payments')) {
        if (failSecond && inserted === 1) throw new Error('second receipt failed');
        return { rows: [{ id: receiptIds[inserted++] }] };
      }
      return { rowCount: 1 };
    },
  };
  return { pool: { connect: async () => client }, calls, receiptIds };
}

test('split service uses one transaction, records each real method and links both receipts', async () => {
  const { pool, calls, receiptIds } = mockPool();
  assert.deepEqual(await recordSplitPayment(pool, input(), randomUUID()), receiptIds);
  assert.deepEqual(calls.filter(([sql]) => sql.startsWith('INSERT INTO payments')).map(([, p]) => p.slice(1, 3)), [['CASH', '40.00'], ['BANK_TRANSFER', '30.00']]);
  assert.equal(calls.filter(([sql]) => sql.startsWith('INSERT INTO split_payment_receipts')).length, 2);
  assert.equal(calls[0][0], 'BEGIN');
  assert.equal(calls.at(-2)[0], 'COMMIT');
});

test('split service rolls back when a later receipt fails and does not recreate a previously committed batch', async () => {
  const failed = mockPool({ failSecond: true });
  await assert.rejects(recordSplitPayment(failed.pool, input(), randomUUID()), /second receipt failed/);
  assert.equal(failed.calls.at(-2)[0], 'ROLLBACK');
  assert.equal(failed.calls.some(([sql]) => sql === 'COMMIT'), false);
  const retried = mockPool({ replay: true });
  assert.deepEqual(await recordSplitPayment(retried.pool, input(), randomUUID()), retried.receiptIds);
  assert.equal(retried.calls.some(([sql]) => sql.startsWith('INSERT INTO payments')), false);
  const mismatched = mockPool({ replay: true, matches: false });
  await assert.rejects(recordSplitPayment(mismatched.pool, input(), randomUUID()), /Request key reused/);
  assert.equal(mismatched.calls.at(-2)[0], 'ROLLBACK');
});
