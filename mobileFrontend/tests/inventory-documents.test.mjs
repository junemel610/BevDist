import test from 'node:test';
import assert from 'node:assert/strict';
import { inventorySummaryGroups, layoutInventorySummary, inventorySummaryPdf } from '../src/components/inventory/inventoryDocuments.js';
import { textWidth } from '../src/components/documents/pdfLayout.js';
const product = (name, totalStock, supplier = 'Coca-Cola', reservedStock = 0) => ({ name, supplier, casePackIds:['B'], stockByCasePack:{B:{totalStock,reservedStock}} });
const date = '2026-12-29';
function assertPageBounds(layout) {
  for (const cmd of layout.commands) {
    if (cmd.kind === 'line') {
      assert.ok(cmd.x >= 36 && cmd.x2 <= 576 + 1e-6 && cmd.y <= 756 + 1e-6);
      continue;
    }
    const w = textWidth(cmd.text, cmd.size, cmd.bold);
    const left = cmd.x - (cmd.align === 'right' ? w : cmd.align === 'center' ? w / 2 : 0);
    assert.ok(left >= 36 - 1e-6 && left + w <= 576 + 1e-6 && cmd.y < 756, cmd.text);
  }
}

test('grouping preserves original product order and physical stock within each supplier', () => {
  const products = [product('C/R/S/ZXL', 2.5, 'Coca-Cola', 1), product('Pepsi Zero', 0, 'Pepsi'), product('Sprite', 4, 'Coca-Cola'), product('RC Mega', 3, 'ARC Product')];
  assert.deepEqual(inventorySummaryGroups(products), [
    { supplier:'ARC Product', rows:[{name:'RC Mega',quantity:'3'}] },
    { supplier:'Coca-Cola', rows:[{name:'C/R/S/ZXL',quantity:'2 1/2'},{name:'Sprite',quantity:'4'}] },
    { supplier:'Pepsi', rows:[{name:'Pepsi Zero',quantity:'0'}] },
  ]);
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
  assert.equal(texts.filter(c => c.text === 'Quantity').length, suppliers.length);
  assert.ok(!texts.some(c => c.text === 'Product'));
  for (const supplier of suppliers) {
    const heading = texts.find(c => c.text === supplier);
    const quantity = texts[texts.indexOf(heading) + 1];
    assert.equal(quantity.text, 'Quantity');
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
  assert.equal(texts.filter(c => c.text === 'Quantity').length, texts.filter(c => c.text.startsWith('Coca-Cola')).length);
  assertPageBounds(layout);
});

test('long product names wrap within their table and stock stays on the first line', () => {
  const products = Array.from({length: 42}, (_,i) => product(`Water product with a particularly long name and description ${i}`, i, 'Supplier with a long name'));
  const layout = layoutInventorySummary(products,date);
  assert.ok(layout);
  const texts = layout.commands.filter(c => c.kind === 'text');
  assert.equal(texts.filter(c => c.align === 'right' && /^\d+$/.test(c.text)).length, products.length);
  assertPageBounds(layout);
});

test('empty inventory is explicit, and overflow fails instead of clipping or dropping products', () => {
  assert.equal(layoutInventorySummary([],date).rowCount, 0);
  assert.ok(layoutInventorySummary([],date).commands.some(c => c.text === 'No products in inventory.'));
  assert.throws(() => inventorySummaryPdf(Array.from({length: 1200}, (_, i) => product(`Item ${i}`, 10)), date), /cannot fit readably/);
});
