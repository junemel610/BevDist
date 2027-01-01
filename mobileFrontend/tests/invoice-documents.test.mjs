import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from '@redoper1/xlsx-js-style';
import { invoiceWorkbook } from '../src/components/orders/invoiceDocuments.js';
import { invoicePdf, layoutInvoice, invoicePrintRows, INVOICE_PAPERS, INVOICE_MARGINS, recommendInvoicePaper, shortInvoiceNumber } from '../src/components/orders/invoiceLayout.js';
import { onePagePrintHtml, textWidth } from '../src/components/documents/pdfLayout.js';

const order = {
  invoiceNumber: 'INV-TEST', date: '2026-10-24', customer: { name: 'Store <One>', address: 'Street', contact: '09123456789' },
  items: [{ productName: 'Beverage', packLabel: 'A', quantity: 2, casePrice: 100 }],
  containerReturns: [{ kind: 'return', type: 'A <empty> & crates', quantity: 0.5, amountPerCase: 20, refundPerCase: 20, amountTotal: 10, refundTotal: 10 }],
  subtotal: 200, containerDepositTotal: 0, containerRefundTotal: 10, grandTotal: 190,
};
const invoice = { invoiceNumber: order.invoiceNumber, amountPaid: 50, remainingBalance: 140, status: 'partial' };

test('PDF retains exact margins, shortened ID, customer name, product names and final total', () => {
  const data = { ...order, invoiceNumber: 'INV-20261024-0001' };
  const layout = layoutInvoice(data, 'medium');
  const texts = layout.commands.map(c => c.text).filter(Boolean);
  assert.equal(layout.fontSize, 9.5);
  assert.ok(texts.includes('INV-0001'));
  assert.ok(texts.includes('Store <One>'));
  assert.ok(texts.includes('Beverage'));
  assert.ok(texts.includes('Deposit/Returns'));
  assert.ok(texts.includes('-10'));
  assert.equal(texts.at(-1), '190');
  assert.ok(!texts.includes('Paid') && !texts.includes('Remaining balance'));
  assert.match(invoicePdf(data, 'medium'), /\/MediaBox \[0 0 306 396\]/);
  assert.equal(shortInvoiceNumber('INV-102026-00000001'), 'INV-00000001');
});

test('large uses a 0.25-inch top margin while small and medium keep 0.125-inch margins and preserve the notes area', () => {
  assert.deepEqual(INVOICE_MARGINS, { left: 18, top: 9, right: 54, bottom: 54 });
  for (const paper of Object.keys(INVOICE_PAPERS)) {
    const result = layoutInvoice(order, paper);
    const first = result.commands.find(c => c.kind === 'text');
    assert.equal(first.text, "Mila's Store");
    const expectedTop = paper === 'large' ? 18 : 9;
    assert.ok(Math.abs(first.y - expectedTop - first.size * .82) < 1e-6);
    const html = onePagePrintHtml(result);
    assert.match(html, new RegExp(`<text[^>]* y="${Number(first.y.toFixed(3))}"[^>]*>Mila&#39;s Store</text>`));
    assert.ok(result.contentBottom <= result.height - INVOICE_MARGINS.bottom);
  }
});

test('portrait invoices use two measured font sizes, separated headings, centered quantity and a short total rule', () => {
  const data = { ...order, invoiceNumber: 'INV-20261024-0001', previousBalanceTotal: 500, containerDepositTotal: 200, grandTotal: 890 };
  const layout = layoutInvoice(data, 'medium');
  assert.equal(layout.fontSize, 9.5);
  assert.ok(Math.abs(layout.secondaryFontSize - 7.125) < 1e-6);
  const get = text => layout.commands.find(c => c.text === text);
  for (const text of ["Mila's Store", '09569569553 / 856-70568', 'INV-0001', '10/24/26', 'Qty', 'Price', '2', '200', '+200 / -10', '+500']) {
    assert.equal(get(text).size, layout.secondaryFontSize, text);
  }
  for (const text of ['Store <One>', 'Product', 'Beverage', 'Deposit/Returns', 'Previous Balance', 'Total', '890']) {
    assert.equal(get(text).size, layout.fontSize, text);
  }
  assert.equal(get('Store <One>').align, 'center');
  assert.ok(get('Store <One>').y > get('INV-0001').y);
  assert.ok(get('Product').y > get('Store <One>').y);
  assert.equal(get('Qty').x, get('2').x);
  assert.equal(get('Price').x, get('200').x);
  assert.ok(get('Qty').x < INVOICE_MARGINS.left + (layout.width - INVOICE_MARGINS.left - INVOICE_MARGINS.right) * .70);
  assert.equal(get('200').align, 'right');
  const [tableRule, totalRule] = layout.commands.filter(c => c.kind === 'line');
  assert.equal(tableRule.x, INVOICE_MARGINS.left);
  assert.ok(totalRule.x > tableRule.x);
  assert.equal(totalRule.x2, tableRule.x2);
  assert.ok(totalRule.y > get('+500').y && totalRule.y < get('Total').y);
  assert.equal(get('890').bold, true);
});

test('all adjustment combinations fit maximum samples within exact margins and use measured font sizing', () => {
  const expected = { small: [306, 360], medium: [306, 396], large: [306, 432] };
  for (const [paper, count] of [['small', 6], ['medium', 10], ['large', 24]]) {
    for (let mask = 0; mask < 8; mask++) {
      const data = { ...order, customer: { name: 'Long Store Address' }, items: Array.from({length:count}, (_, i) => ({productName: `C/R/S/ZXL ${i + 1}`, quantity: 2, casePrice: 100})), containerDepositTotal: mask & 1 ? 200 : 0, containerRefundTotal: mask & 2 ? 100 : 0, previousBalanceTotal: mask & 4 ? 500 : 0, grandTotal: count * 200 + (mask & 1 ? 200 : 0) - (mask & 2 ? 100 : 0) + (mask & 4 ? 500 : 0) };
      const result = layoutInvoice(data, paper);
      assert.ok(result, `${paper} mask ${mask}`);
      assert.deepEqual([result.width, result.height], expected[paper]);
      assert.ok(result.fontSize <= 9.5 && result.fontSize >= 8);
      assert.equal(result.secondaryFontSize, result.fontSize * .75);
      assert.ok(result.secondaryFontSize >= 6);
      assert.equal(recommendInvoicePaper(data), paper);
      assert.ok(result.contentBottom <= INVOICE_PAPERS[paper].height - INVOICE_MARGINS.bottom + 1e-6);
      for (const cmd of result.commands.filter(c => c.kind === 'text')) {
        const w = textWidth(cmd.text, cmd.size, cmd.bold);
        const left = cmd.x - (cmd.align === 'right' ? w : cmd.align === 'center' ? w / 2 : 0);
        assert.ok(left >= INVOICE_MARGINS.left - 1e-6 && left + w <= result.width - INVOICE_MARGINS.right + 1e-6, cmd.text);
      }
      assert.equal(invoicePrintRows(data).rows.length, count);
      assert.equal(invoicePrintRows(data).extra.length, Number(Boolean(mask & 3)) + Number(Boolean(mask & 4)));
      assert.equal(result.commands.at(-1).text, invoicePrintRows(data).total);
      const pdf = invoicePdf(data, paper);
      assert.match(pdf, /\/Count 1/);
      assert.ok(pdf.includes(`/MediaBox [0 0 ${result.width} ${result.height}]`));
      const print = onePagePrintHtml(result);
      assert.ok(print.includes(`@page { size: ${result.width}pt ${result.height}pt; margin: 0; }`));
      assert.equal((print.match(/<text /g) || []).length, result.commands.filter(c => c.kind === 'text' && c.text).length);
    }
  }
  assert.equal(layoutInvoice({ ...order, containerRefundTotal: 0 }, 'medium').fontSize, 9.5);
  assert.throws(() => invoicePdf({ ...order, items: Array.from({length: 120}, () => order.items[0]) }, 'small'), /cannot fit/);
});

test('smaller primary cap keeps phone numbers, full short ID or product name on one line', () => {
  const data = {
    ...order, invoiceNumber: 'INV-122226-00000001', date: '2026-12-22', customer: { name: '9001 manila' },
    items: [{ productName: 'Summit 1L', quantity: 1, casePrice: 200.2 }],
    containerRefundTotal: 0, containerDepositTotal: 0, grandTotal: 200.2,
  };
  const small = layoutInvoice(data, 'small');
  const texts = small.commands.filter(c => c.kind === 'text');
  assert.equal(small.fontSize, 9.5);
  assert.ok(small.fontSize >= 8);
  for (const label of ['09569569553 / 856-70568', 'INV-00000001', '12/22/26', 'Summit 1L', '9001 manila']) {
    assert.equal(texts.filter(c => c.text === label).length, 1, label);
  }
  assert.equal(texts.find(c => c.text === 'INV-00000001').y, texts.find(c => c.text === '12/22/26').y);
  assert.equal(texts.find(c => c.text === 'Summit 1L').y, texts.find(c => c.text === '1').y);
  assert.equal(texts.at(-1).text, '200.20');
  assert.equal(layoutInvoice(data, 'medium').fontSize, 9.5);
  assert.equal(layoutInvoice(data, 'large').fontSize, 9.5);
});

test('the invoice font still reduces below the new cap when horizontal space requires it', () => {
  const data = { ...order, items: [{ ...order.items[0], productName: 'Mountain Dew 8oz Special Refreshing' }], containerRefundTotal: 0 };
  const small = layoutInvoice(data, 'small');
  assert.ok(small.fontSize < 9.5 && small.fontSize >= 8);
  assert.ok(small.commands.some(c => c.text === 'Mountain Dew 8oz Special Refreshing'));
  assert.equal(small.secondaryFontSize, small.fontSize * .75);
  assert.equal(layoutInvoice(data, 'medium').fontSize, small.fontSize);
});

test('six-product receipt keeps full product names on one line and the right note margin clear', () => {
  const rows = [['Sprite Kasalo', 1, 292], ['Coke Tall 8oz', .5, 215], ['Mountain Dew 8oz', 2, 208],
    ['Cobra Yellow', .5, 303], ['Grande', 5, 629], ['Red Horse 1L', 2, 657]];
  const data = { ...order, invoiceNumber: 'INV-20261229-0001', date: '2026-12-29',
    customer: { name: '811 v cruz' }, items: rows.map(([productName, quantity, casePrice]) => ({ productName, quantity, casePrice })),
    containerRefundTotal: 0, grandTotal: 5426 };
  const result = layoutInvoice(data, 'small');
  assert.ok(result);
  assert.equal(INVOICE_MARGINS.right, 54);
  for (const [name] of rows) assert.ok(result.commands.some(c => c.text === name), name);
  for (const cmd of result.commands) {
    if (cmd.kind === 'line') assert.ok(cmd.x2 <= result.width - INVOICE_MARGINS.right);
    else {
      const width = textWidth(cmd.text, cmd.size, cmd.bold);
      const end = cmd.x + (cmd.align === 'right' ? 0 : cmd.align === 'center' ? width / 2 : width);
      assert.ok(end <= result.width - INVOICE_MARGINS.right + 1e-6, cmd.text);
    }
  }
  assert.equal(result.commands.at(-1).text, '5,426');
});

test('unusually long product names may wrap as a last resort without splitting header details or omitting content', () => {
  const data = { ...order, items: [{ ...order.items[0], productName: 'Extra Long Beverage Product Name Premium Refreshing Drink in Large Returnable Glass Bottles' }], containerRefundTotal: 0 };
  const result = layoutInvoice(data, 'small');
  assert.ok(result);
  const productHeader = result.commands.findIndex(c => c.text === 'Product');
  const totalRule = result.commands.findLastIndex(c => c.kind === 'line');
  const name = result.commands.slice(productHeader + 1, totalRule)
    .filter(c => c.kind === 'text' && c.x === INVOICE_MARGINS.left).map(c => c.text).join(' ');
  assert.equal(name, data.items[0].productName);
  assert.ok(result.commands.some(c => c.text === '09569569553 / 856-70568'));
});

test('representative mixed product names and all adjustments fit portrait paper without splitting adjustment lines', () => {
  const names = ['C/R/S/ZXL', 'Coke Tall 8oz', 'Sprite 8oz', 'Royal 8oz', 'Cobra Green', 'Gatorade',
    'Mountain Dew', 'Pepsi 8oz', 'Cobra Yellow', 'Red Horse 1L', 'Sprite Kasalo', 'Grande',
    'Cobra Red', 'Royal Kasalo', 'Coke Mismo', 'Pepsi 1L', 'Sting', 'Mirinda', '7 Up',
    'RC Cola', 'Summit', 'Wilkins', 'Absolute', 'Zesto'];
  for (const [paper, count] of [['small', 6], ['medium', 10], ['large', 24]]) {
    const items = names.slice(0, count).map((productName, index) => ({ productName, quantity: 2 + index % 3, casePrice: 200 + index * 7 }));
    const data = { ...order, customer: { name: 'Ana Store' }, items, containerDepositTotal: 200,
      containerRefundTotal: 100, previousBalanceTotal: 500, grandTotal: items.reduce((sum, item) => sum + item.quantity * item.casePrice, 600) };
    const result = layoutInvoice(data, paper);
    assert.ok(result, paper);
    const texts = result.commands.filter(c => c.kind === 'text');
    const deposit = texts.find(c => c.text === 'Deposit/Returns');
    const balance = texts.find(c => c.text === 'Previous Balance');
    assert.ok(deposit && balance, paper);
    for (const item of items) assert.ok(texts.some(c => c.text === item.productName), `${paper}: ${item.productName}`);
    assert.equal(deposit.y, texts.find(c => c.text === '+200 / -100').y);
    assert.equal(balance.y, texts.find(c => c.text === '+500').y);
    // Every item has an individual numeric price/quantity on the same row;
    // long names may wrap but may not be omitted.
    const productRows = texts.filter(c => c.align === 'center' && c.size === result.secondaryFontSize && /^\d+$/.test(c.text));
    assert.equal(productRows.length, count);
    assert.equal(texts.at(-1).text, invoicePrintRows(data).total);
  }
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
