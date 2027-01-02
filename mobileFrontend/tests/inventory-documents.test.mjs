import test from 'node:test';
import assert from 'node:assert/strict';
import { inventorySummaryGroups, layoutInventorySummary, inventorySummaryPdf } from '../src/components/inventory/inventoryDocuments.js';
import { totalAvailableStock } from '../src/components/inventory/inventoryUtils.js';
import { textWidth } from '../src/components/documents/pdfLayout.js';
const product = (name, totalStock, supplier = 'Coca-Cola', reservedStock = 0) => ({ name, supplier, casePackIds:['B'], stockByCasePack:{B:{totalStock,reservedStock}} });
const date = '2026-12-29';
function assertPageBounds(layout) {
  for (const cmd of layout.commands) {
    if (cmd.kind === 'fillRect') {
      assert.ok(cmd.x >= 36 && cmd.x + cmd.width <= 576 + 1e-6 && cmd.y >= 36 && cmd.y + cmd.height <= 756 + 1e-6);
      continue;
    }
    if (cmd.kind === 'line') {
      assert.ok(cmd.x >= 36 && cmd.x2 <= 576 + 1e-6 && cmd.y <= 756 + 1e-6);
      continue;
    }
    const w = textWidth(cmd.text, cmd.size, cmd.bold);
    const left = cmd.x - (cmd.align === 'right' ? w : cmd.align === 'center' ? w / 2 : 0);
    assert.ok(left >= 36 - 1e-6 && left + w <= 576 + 1e-6 && cmd.y < 756, cmd.text);
  }
}

test('grouping preserves original product order and available stock within each supplier and computes supplier subtotals', () => {
  const products = [product('C/R/S/ZXL', 2.5, 'Coca-Cola', 1), product('Pepsi Zero', 0, 'Pepsi'), product('Sprite', 4, 'Coca-Cola'), product('RC Mega', 3, 'ARC Product')];
  assert.deepEqual(inventorySummaryGroups(products), [
    { supplier:'ARC Product', availableStock:3, rows:[{name:'RC Mega',quantity:'3'}] },
    { supplier:'Coca-Cola', availableStock:5.5, rows:[{name:'C/R/S/ZXL',quantity:'1 1/2'},{name:'Sprite',quantity:'4'}] },
    { supplier:'Pepsi', availableStock:0, rows:[{name:'Pepsi Zero',quantity:'0'}] },
  ]);
  const groups = inventorySummaryGroups(products);
  assert.equal(groups.reduce((sum, group) => sum + group.availableStock, 0), totalAvailableStock(products));
  const layout = layoutInventorySummary(products, date);
  const texts = layout.commands.filter(c => c.kind === 'text');
  assert.equal(texts.filter(c => c.text === 'Total Available Stock: 8 1/2 cases' && c.bold).length, 1);
  for (const [label, quantity] of [['ARC Product Subtotal', '3'], ['Coca-Cola Subtotal', '5 1/2'], ['Pepsi Subtotal', '0']]) {
    const index = texts.findIndex(c => c.text === label);
    assert.ok(index >= 0);
    assert.ok(texts[index].bold);
    assert.equal(texts[index + 1].text, quantity);
    assert.ok(texts[index + 1].bold);
    assert.equal(texts[index + 1].y, texts[index].y);
    const shade = layout.commands.find(c => c.kind === 'fillRect' && texts[index].y > c.y && texts[index].y < c.y + c.height);
    assert.ok(shade);
  }
  assert.equal(layout.commands.filter(c => c.kind === 'fillRect').length, groups.length);
  assert.ok(!texts.some(c => /Grand Total/i.test(c.text)));
  assertPageBounds(layout);
  assert.match(inventorySummaryPdf(products, date), /q 0\.92 g .* re f Q/);
});

test('one Letter page contains all supplier tables with aligned product and quantity columns', () => {
  const suppliers = ['ARC Product', 'Asia Brewery', 'Coca-Cola', 'Magnolia Product', 'Pepsi', 'San Miguel'];
  const products = Array.from({length: 54}, (_,i) => product(`Product ${i}`, i + .5, suppliers[i % 6]));
  const layout = layoutInventorySummary(products,date);
  assert.equal(layout.rowCount, products.length);
  assert.equal(layout.fontSize, 12);
  const texts = layout.commands.filter(c => c.kind === 'text');
  assert.deepEqual(texts.filter(c => /^Product \d+$/.test(c.text)).map(c => c.text), inventorySummaryGroups(products).flatMap(group => group.rows.map(row => row.name)));
  assert.deepEqual(texts.filter(c => suppliers.includes(c.text)).map(c => c.text), suppliers);
  assert.equal(texts.filter(c => c.text === 'Available Qty').length, suppliers.length);
  assert.ok(!texts.some(c => c.text === 'Product'));
  for (const supplier of suppliers) {
    const heading = texts.find(c => c.text === supplier);
    const quantity = texts[texts.indexOf(heading) + 1];
    assert.equal(quantity.text, 'Available Qty');
    assert.equal(quantity.y, heading.y);
  }
  for (const row of products) {
    const command = texts.find(c => c.text === row.name);
    const quantity = texts[texts.indexOf(command) + 1];
    assert.equal(quantity.y, command.y);
    assert.equal(quantity.align, 'right');
  }
  assertPageBounds(layout);
  const pdf = inventorySummaryPdf(products, date);
  assert.match(pdf, /\/MediaBox \[0 0 612 792\]/);
  assert.match(pdf, /\/Count 1/);
});

test('large supplier sections repeat their headings without losing products or making orphan headings', () => {
  const products = Array.from({length: 62}, (_,i) => product(`Product ${i}`, i));
  const layout = layoutInventorySummary(products,date);
  const texts = layout.commands.filter(c => c.kind === 'text');
  assert.ok(texts.some(c => c.text === 'Coca-Cola (cont.)'));
  assert.deepEqual(texts.filter(c => /^Product \d+$/.test(c.text)).map(c => c.text), products.map(p => p.name));
  assert.equal(texts.filter(c => c.text === 'Available Qty').length, texts.filter(c => c.text === 'Coca-Cola' || c.text === 'Coca-Cola (cont.)').length);
  assert.equal(texts.filter(c => c.text === 'Coca-Cola Subtotal').length, 1);
  assert.equal(layout.commands.filter(c => c.kind === 'fillRect').length, 1);
  const lastProduct = texts.find(c => c.text === 'Product 61');
  const subtotal = texts.find(c => c.text === 'Coca-Cola Subtotal');
  assert.equal(subtotal.x, lastProduct.x);
  assert.ok(subtotal.y > lastProduct.y);
  assertPageBounds(layout);
});

test('long product names wrap within their table and stock stays on the first line', () => {
  const products = Array.from({length: 42}, (_,i) => product(`Water product with a particularly long name and description ${i}`, i, 'Supplier with a long name'));
  const layout = layoutInventorySummary(products,date);
  assert.ok(layout);
  const texts = layout.commands.filter(c => c.kind === 'text');
  assert.equal(texts.filter(c => c.align === 'right' && !c.bold && /^\d+$/.test(c.text)).length, products.length);
  assertPageBounds(layout);
});

test('empty inventory is explicit, and overflow fails instead of clipping or dropping products', () => {
  assert.equal(layoutInventorySummary([],date).rowCount, 0);
  assert.ok(layoutInventorySummary([],date).commands.some(c => c.text === 'Total Available Stock: 0 cases'));
  assert.ok(layoutInventorySummary([],date).commands.some(c => c.text === 'No products in inventory.'));
  assert.throws(() => inventorySummaryPdf(Array.from({length: 1200}, (_, i) => product(`Item ${i}`, 10)), date), /cannot fit readably/);
});
