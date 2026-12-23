import test from 'node:test';
import assert from 'node:assert/strict';
import { nextInvoiceNumber } from '../src/components/orders/invoiceNumberPreview.js';

test('invoice number preview advances this Manila day and resets on the next day', () => {
  const records = [
    { invoiceNumber: 'INV-20261109-0009' },
    { invoiceNumber: 'INV-20261108-0007' },
    { invoiceNumber: 'INV-20261109-0002', status: 'cancelled' },
    { invoiceNumber: 'legacy-7' },
  ];
  assert.equal(nextInvoiceNumber(records, new Date('2026-11-09T02:00:00Z')), 'INV-20261109-0010');
  assert.equal(nextInvoiceNumber(records, new Date('2026-11-10T02:00:00Z')), 'INV-20261110-0001');
  assert.equal(nextInvoiceNumber([], new Date('2026-11-09T16:00:00Z')), 'INV-20261110-0001');
});
