import test from 'node:test';
import assert from 'node:assert/strict';
import { inventorySummaryRows, layoutInventorySummary, inventorySummaryPdf } from '../src/components/inventory/inventoryDocuments.js';
import { textWidth } from '../src/components/documents/pdfLayout.js';
const product = (name, totalStock, reservedStock = 0) => ({ name, casePackIds:['B'], stockByCasePack:{B:{totalStock,reservedStock}} });
test('one Letter page retains full ordered physical inventory including zero and half cases', () => {
  const products = [product('C/R/S/ZXL', 2.5, 1), product('Zero', 0), ...Array.from({length: 54}, (_,i) => product(`Product ${i}`, i))];
  const rows = inventorySummaryRows(products);
  assert.deepEqual(rows.slice(0,2), ['C/R/S/ZXL – 2 1/2','Zero – 0']);
  const layout = layoutInventorySummary(products,'2026-12-29');
  assert.equal(layout.rowCount, products.length);
  assert.deepEqual(layout.commands.slice(2).map(c => c.text), rows);
  for (const cmd of layout.commands.slice(2)) assert.ok(cmd.x + textWidth(cmd.text,cmd.size) <= 576 && cmd.y < 756);
  const pdf = inventorySummaryPdf(products, '2026-12-29');
  assert.match(pdf, /\/MediaBox \[0 0 612 792\]/);
  assert.match(pdf, /\/Count 1/);
});
test('overflow fails instead of clipping or dropping products', () => {
  assert.throws(() => inventorySummaryPdf(Array.from({length: 1200}, (_, i) => product(`Item ${i}`, 10)), '2026-12-29'), /cannot fit readably/);
});
