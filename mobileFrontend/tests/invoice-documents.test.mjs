import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from '@redoper1/xlsx-js-style';
import { invoiceWorkbook } from '../src/components/orders/invoiceDocuments.js';
import { invoicePdf, layoutInvoice, invoicePrintRows, INVOICE_PAPERS, shortInvoiceNumber } from '../src/components/orders/invoiceLayout.js';
import { onePagePrintHtml, textWidth } from '../src/components/documents/pdfLayout.js';

const order = {
  invoiceNumber: 'INV-TEST', date: '2026-10-24', customer: { name: 'Store <One>', address: 'Street', contact: '09123456789' },
  items: [{ productName: 'Beverage', packLabel: 'A', quantity: 2, casePrice: 100 }],
  containerReturns: [{ kind: 'return', type: 'A <empty> & crates', quantity: 0.5, amountPerCase: 20, refundPerCase: 20, amountTotal: 10, refundTotal: 10 }],
  subtotal: 200, containerDepositTotal: 0, containerRefundTotal: 10, grandTotal: 190,
};
const invoice = { invoiceNumber: order.invoiceNumber, amountPaid: 50, remainingBalance: 140, status: 'partial' };

test('PDF retains exact margins, shortened ID, address, product names and final total', () => {
  const data = { ...order, invoiceNumber: 'INV-20261024-0001' };
  const layout = layoutInvoice(data, 'medium');
  const texts = layout.commands.map(c => c.text).filter(Boolean);
  assert.equal(layout.fontSize, 14.4);
  assert.ok(texts.includes('INV-0001'));
  assert.ok(texts.includes('Store <One>'));
  assert.ok(texts.includes('Beverage'));
  assert.ok(texts.includes('Deposit/Returns'));
  assert.ok(texts.includes('-10'));
  assert.equal(texts.at(-1), '190');
  assert.ok(!texts.includes('Paid') && !texts.includes('Remaining balance'));
  assert.match(invoicePdf(data, 'medium'), /\/MediaBox \[0 0 306 270\]/);
  assert.equal(shortInvoiceNumber('INV-102026-00000001'), 'INV-00000001');
});

test('all adjustment combinations fit maximum samples within exact margins and use measured font sizing', () => {
  for (const [paper, count] of [['small', 6], ['medium', 10], ['large', 24]]) {
    for (let mask = 0; mask < 8; mask++) {
      const data = { ...order, customer: { name: 'Long Store Address' }, items: Array.from({length:count}, (_, i) => ({productName: `C/R/S/ZXL ${i + 1}`, quantity: 2, casePrice: 100})), containerDepositTotal: mask & 1 ? 200 : 0, containerRefundTotal: mask & 2 ? 100 : 0, previousBalanceTotal: mask & 4 ? 500 : 0, grandTotal: count * 200 + (mask & 1 ? 200 : 0) - (mask & 2 ? 100 : 0) + (mask & 4 ? 500 : 0) };
      const result = layoutInvoice(data, paper);
      assert.ok(result, `${paper} mask ${mask}`);
      assert.ok(result.fontSize <= 14.4 && result.fontSize >= 8);
      assert.ok(result.contentBottom <= INVOICE_PAPERS[paper].height - 54 + 1e-6);
      for (const cmd of result.commands.filter(c => c.kind === 'text')) {
        const w = textWidth(cmd.text, cmd.size, cmd.bold);
        const left = cmd.x - (cmd.align === 'right' ? w : cmd.align === 'center' ? w / 2 : 0);
        assert.ok(left >= 18 - 1e-6 && left + w <= 252 + 1e-6, cmd.text);
      }
      assert.equal(invoicePrintRows(data).rows.length, count);
      assert.equal(invoicePrintRows(data).extra.length, Number(Boolean(mask & 3)) + Number(Boolean(mask & 4)));
      assert.equal(result.commands.at(-1).text, invoicePrintRows(data).total);
      assert.match(invoicePdf(data, paper), /\/Count 1/);
      const print = onePagePrintHtml(result);
      assert.ok(print.includes(`@page { size: ${result.width}pt ${result.height}pt; margin: 0; }`));
      assert.equal((print.match(/<text /g) || []).length, result.commands.filter(c => c.kind === 'text' && c.text).length);
    }
  }
  assert.equal(layoutInvoice({ ...order, containerRefundTotal: 0 }, 'small').fontSize, 14.4);
  assert.throws(() => invoicePdf({ ...order, items: Array.from({length: 120}, () => order.items[0]) }, 'small'), /cannot fit/);
});

test('styled Excel serializes return lines, numeric deductions, totals, and valid summary merges', () => {
  for (const count of [0, 1, 3]) {
    const data = { ...order, containerReturns: Array.from({ length: count }, () => order.containerReturns[0]), containerRefundTotal: count * 10, grandTotal: 200 - count * 10 };
    const workbook = invoiceWorkbook(data, invoice);
    const sheet = workbook.Sheets.Invoice;
    const roundtrip = XLSX.read(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
    const rows = XLSX.utils.sheet_to_json(roundtrip.Sheets.Invoice, { header: 1 });
    assert.equal(rows.filter(row => String(row[0]).startsWith('Return:')).length, count);
    assert.equal(rows.find(row => row[0] === 'Returns deducted')[3], (count ? -count * 10 : 0));
    assert.equal(rows.find(row => row[0] === 'GRAND TOTAL')[3], 200 - count * 10);
    const totalRow = rows.findIndex(row => row[0] === 'GRAND TOTAL');
    // sheet_to_json retains blank rows in array mode, so its row indexes match sheet coordinates.
    assert.equal(sheet[`A${totalRow + 1}`].s.font.bold, true);
    assert.ok(sheet['!merges'].some(range => range.s.r === totalRow && range.e.c === 2));
  }
});

test('invoice exports show deposits as additions to the invoice total', () => {
  const depositOrder = {
    ...order,
    containerReturns: [{ kind: 'deposit', type: 'Bottle crate', quantity: 0.5, amountPerCase: 50, amountTotal: 25 }],
    containerDepositTotal: 25,
    containerRefundTotal: 0,
    grandTotal: 225,
  };
  assert.deepEqual(invoicePrintRows(depositOrder).extra, [{ label: 'Deposit/Returns', amount: '+25' }]);
  const rows = XLSX.utils.sheet_to_json(invoiceWorkbook(depositOrder, invoice).Sheets.Invoice, { header: 1 });
  assert.equal(rows.find(row => row[0] === 'Deposits added')[3], 25);
  assert.equal(rows.find(row => row[0] === 'GRAND TOTAL')[3], 225);
});

test('PDF and Excel use the same store identity, invoice details, and three-column invoice layout', () => {
  const rows = XLSX.utils.sheet_to_json(invoiceWorkbook(order, invoice).Sheets.Invoice, { header: 1 });
  assert.equal(rows[0][0], "Mila's Store");
  assert.equal(rows[1][0], '737 San Diego St');
  assert.equal(rows[2][0], 'Sampaloc, Manila, 1008');
  assert.deepEqual(rows.slice(8, 11).map(row => row.slice(0, 2)), [
    ['Address:', 'Store <One>'],
    ['Name:', 'Street'],
    ['Contact / Tel No:', '09123456789'],
  ]);
  assert.deepEqual(rows[12], ['Product', '', 'QTY', 'PRICE']);
});

test('PDF and Excel group supplier lines for every invoice status without changing totals', () => {
  const products = [{ id: 'm', supplier: 'Magnolia' }, { id: 'c', supplier: 'Coke' }, { id: 'p', supplier: 'Pepsi' }];
  const items = ['m', 'p', 'c'].map(productId => ({ productId, productName: `Custom ${productId}`, quantity: 1, casePrice: 100 }));
  for (const status of ['unpaid', 'partial', 'paid', 'transferred', 'cancelled']) {
    const data = { ...order, items };
    const summary = { ...invoice, status };
    assert.deepEqual(invoicePrintRows(data, products).rows.map(row => row.label), ['Custom c', 'Custom p', 'Custom m']);
    const rows = XLSX.utils.sheet_to_json(invoiceWorkbook(data, summary, products).Sheets.Invoice, { header: 1 });
    assert.deepEqual(rows.filter(row => String(row[0]).startsWith('Custom ')).map(row => row[0].split('\n')[0]), ['Custom c', 'Custom p', 'Custom m']);
    assert.equal(rows.find(row => row[0] === 'GRAND TOTAL')[3], order.grandTotal);
    assert.deepEqual(data.items, items);
  }
});


test('browser print escapes customer and product labels instead of interpreting them as markup', () => {
  const data = { ...order, customer: { name: 'Store <One> & Two' }, items: [{ ...order.items[0], productName: '<script>' }] };
  const html = onePagePrintHtml(layoutInvoice(data, 'medium'));
  assert.ok(html.includes('&lt;One&gt;'));
  assert.ok(html.includes('&amp;'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('<script>'));
});
