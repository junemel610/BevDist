import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentMethodHistory } from '../src/components/balances/paymentMethodHistory.js';

const customer = { id: 'c1', name: 'Customer One' };
const receipt = (id, method, amountReceived, allocations = [], date = '2026-12-29') => ({ id, customerId: customer.id, method, amountReceived, allocations, date });
const allocation = (invoiceId, amountApplied) => ({ invoiceId, amountApplied });

test('method history counts each receipt once, sums allocations, and retains unallocated receipts', () => {
  const payments = [receipt('g1', 'GCash', 1200, [allocation('i1', 400), allocation('i2', 600)]), receipt('g2', 'GCash', 50, [], '2026-12-30'), receipt('b1', 'Bank Transfer', 300, [allocation('i3', 300)]), receipt('c1', 'Cash', 999, [])];
  const legacy = [{ id: 'g1:i1', customerName: 'Historical Customer', invoiceNumber: 'INV-001', amountReceived: 99999, amountApplied: 99999 }];
  const orders = [{ id: 'i2', customerId: customer.id, invoiceNumber: 'INV-002', customer }];
  const gcash = paymentMethodHistory(payments, legacy, [customer], orders, 'GCash');
  assert.deepEqual(gcash.totals, { received: 1250, applied: 1000, excess: 250 });
  assert.deepEqual(gcash.transactions.map(row => row.id), ['g2:unallocated', 'g1:i1', 'g1:i2']);
  assert.equal(gcash.transactions[0].unallocated, true);
  assert.equal(gcash.transactions[0].amountReceived, 50);
  assert.equal(gcash.transactions[0].amountApplied, 0);
  assert.equal(gcash.transactions[1].customerName, 'Historical Customer');
  assert.equal(gcash.transactions[1].invoiceNumber, 'INV-001');
  assert.equal(gcash.transactions[1].amountApplied, 400);
  assert.equal(gcash.transactions[1].excess, 0);
  assert.equal(gcash.transactions[2].invoiceNumber, 'INV-002');
  assert.equal(gcash.transactions[2].excess, 200);
  assert.equal(gcash.transactions.reduce((sum, row) => sum + row.amountReceived, 0), 1250);
  const bank = paymentMethodHistory(payments, legacy, [customer], orders, 'Bank Transfer');
  assert.deepEqual(bank.totals, { received: 300, applied: 300, excess: 0 });
  assert.equal(bank.transactions.length, 1);
});

test('decimal payments reconcile exactly to cents and never include another method', () => {
  const payments = [receipt('b1', 'Bank Transfer', 100.33, [allocation('i1', 50.11), allocation('i2', 30.12)]), receipt('b2', 'Bank Transfer', 0.1, []), receipt('b3', 'Bank Transfer', 0.2, []), receipt('g1', 'GCash', 99.99, [])];
  const result = paymentMethodHistory(payments, [], [customer], [], 'Bank Transfer');
  assert.deepEqual(result.totals, { received: 100.63, applied: 80.23, excess: 20.4 });
  assert.deepEqual(paymentMethodHistory(payments, [], [], [], 'Cash'), { totals: { received: 0, applied: 0, excess: 0 }, transactions: [] });
});

test('unallocated historical receipt remains visible if the customer is archived', () => {
  const payments = [receipt('g1', 'GCash', 75)];
  const orders = [{ id: 'old', customerId: customer.id, customer: { name: 'Former Customer' } }];
  const result = paymentMethodHistory(payments, [], [], orders, 'GCash');
  assert.equal(result.transactions[0].customerName, 'Former Customer');
  assert.deepEqual(result.totals, { received: 75, applied: 0, excess: 75 });
});
