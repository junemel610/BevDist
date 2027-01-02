import test from 'node:test';
import assert from 'node:assert/strict';
import { availableStock, canDeleteProduct, casePackStockState, createProductProfile, filterInventoryProducts, isValidInventoryUpdate, productStockState, stockForCasePack, stockState, totalAvailableStock } from '../src/components/inventory/inventoryUtils.js';

const products = [
  { id: 'a', name: 'Cola 1.5L', supplier: 'Coca-Cola', totalStock: 30, reservedStock: 10 },
  { id: 'b', name: 'Orange soda', supplier: 'Pepsi', totalStock: 18, reservedStock: 5 },
  { id: 'c', name: 'Water', supplier: 'Others', totalStock: 4, reservedStock: 4 },
];

test('inventory stock status uses available cases and the 15-case threshold', () => {
  assert.equal(stockState(16), 'healthy');
  assert.equal(stockState(15), 'low');
  assert.equal(stockState(1), 'low');
  assert.equal(stockState(0), 'out');
  assert.equal(stockState(-1), 'out');
});

test('product-specific low stock threshold includes stock exactly at threshold and cannot be hidden by healthy override', () => {
  const product = { casePackIds: ['B'], stockStatusOverride: 'healthy', stockByCasePack: { B: { totalStock: 10, reservedStock: 0, lowStockThreshold: 10 } } };
  assert.equal(casePackStockState(product, 'B'), 'low');
  assert.equal(casePackStockState({ ...product, stockByCasePack: { B: { totalStock: 10.5, reservedStock: 0, lowStockThreshold: 10 } } }, 'B'), 'healthy');
  assert.equal(casePackStockState({ ...product, stockByCasePack: { B: { totalStock: 11, reservedStock: 1, lowStockThreshold: 10 } } }, 'B'), 'low');
  assert.equal(casePackStockState({ ...product, stockByCasePack: { B: { totalStock: 10, reservedStock: 10, lowStockThreshold: 10 } } }, 'B'), 'out');
});

test('products with active stock reservations cannot be deleted', () => {
  assert.equal(canDeleteProduct({ reservedStock: 0 }), true);
  assert.equal(canDeleteProduct({ reservedStock: 0.5 }), false);
  assert.equal(canDeleteProduct({ stockByCasePack: { A: { totalStock: 0.5, reservedStock: 0 } } }), false);
  assert.equal(canDeleteProduct({ stockByCasePack: { A: { totalStock: 0, reservedStock: 0 } } }), true);
});

test('inventory filters combine product or supplier search, status, and supplier', () => {
  assert.deepEqual(filterInventoryProducts(products, { search: 'PEPSI' }).map(item => item.id), ['b']);
  assert.deepEqual(filterInventoryProducts(products, { status: 'low' }).map(item => item.id), ['b']);
  assert.deepEqual(filterInventoryProducts(products, { supplier: 'Others', status: 'out' }).map(item => item.id), ['c']);
  assert.deepEqual(filterInventoryProducts(products, { search: 'missing' }), []);
});

test('inventory uses one generic case unit and edits preserve reservations', () => {
  const product = { name: 'Cola', reservedStock: 0, casePackIds: ['B'], stockByCasePack: { B: { totalStock: 4, reservedStock: 1 } } };
  assert.equal(availableStock(product, 'B'), 3);
  assert.equal(availableStock(product), 3);
  assert.deepEqual(stockForCasePack(product, 'B'), { totalStock: 4, reservedStock: 1 });
  assert.equal(isValidInventoryUpdate(product, { B: { totalStock: 2.5 } }, ['B'], { B: 250 }), true);
  assert.equal(isValidInventoryUpdate(product, { B: { totalStock: 0.5 } }, ['B'], { B: 250 }), false);
  assert.equal(isValidInventoryUpdate(product, { B: { totalStock: 4 } }, ['A'], { A: 120 }), false);
  assert.equal(isValidInventoryUpdate(product, { B: { totalStock: 4 } }, ['B'], { B: 0 }), false);
  assert.equal(isValidInventoryUpdate(product, {}, [], {}), false);
});

test('inventory status reflects the standardized case quantity', () => {
  const product = { name: 'Cola', supplier: 'Coca-Cola', casePackIds: ['B'], stockByCasePack: { B: { totalStock: 2, reservedStock: 0 } } };
  assert.equal(productStockState(product), 'low');
  assert.deepEqual(filterInventoryProducts([product], { status: 'low' }), [product]);
});

test('manual stock status cannot hide an out-of-stock or threshold warning', () => {
  const product = { name: 'Cola', supplier: 'Coca-Cola', casePackIds: ['B'], stockStatusOverride: 'healthy', stockByCasePack: { B: { totalStock: 0, reservedStock: 0 } } };
  assert.equal(productStockState(product), 'out');
  assert.deepEqual(filterInventoryProducts([product], { status: 'healthy' }), []);
  assert.deepEqual(filterInventoryProducts([product], { status: 'out' }), [product]);
  assert.equal(availableStock(product, 'B'), 0);
  assert.equal(productStockState({ ...product, stockStatusOverride: null }), 'out');
});

test('new products save generic case quantities with a direct case price', () => {
  const { product, error } = createProductProfile(products, {
    name: 'New Pack Drink', supplier: 'Local supplier',
    stockByCasePack: { B: { totalStock: '2.5' } }, casePackIds: ['B'], casePrices: { B: '430' },
  }, () => 'custom');
  assert.equal(error, null);
  assert.deepEqual(product, {
    id: 'custom', name: 'New Pack Drink', supplier: 'Local supplier',
    stockByCasePack: { B: { totalStock: 2.5, reservedStock: 0 } }, casePackIds: ['B'], casePrices: { B: 430 },
  });
});

test('new inventory products reject duplicate or invalid product details', () => {
  assert.match(createProductProfile(products, {
    name: ' cola 1.5l ', supplier: 'Coca-Cola', stockByCasePack: { A: { totalStock: 20 } },
    casePackIds: ['A'], casePrices: { A: 100 },
  }).error, /already exists/);
  for (const profile of [
    { name: '', supplier: 'Supplier', stockByCasePack: { A: { totalStock: 1 } }, casePackIds: ['A'], casePrices: { A: 5 } },
    { name: 'New', supplier: '', stockByCasePack: { A: { totalStock: 1 } }, casePackIds: ['A'], casePrices: { A: 5 } },
    { name: 'New', supplier: 'Supplier', stockByCasePack: { A: { totalStock: -1 } }, casePackIds: ['A'], casePrices: { A: 5 } },
    { name: 'New', supplier: 'Supplier', stockByCasePack: { A: { totalStock: 1.25 } }, casePackIds: ['A'], casePrices: { A: 5 } },
    { name: 'New', supplier: 'Supplier', stockByCasePack: { A: { totalStock: 1 } }, casePackIds: ['A'], casePrices: { A: 0 } },
    { name: 'New', supplier: 'Supplier', stockByCasePack: {}, casePackIds: [], casePrices: {} },
  ]) assert.ok(createProductProfile(products, profile).error);
});

test('overall available stock sums unique case packs and legacy products without counting reservations twice', () => {
  const mixed = [
    { casePackIds: ['A', 'B', 'B'], totalStock: 100, reservedStock: 50, stockByCasePack: {
      A: { totalStock: 10, reservedStock: 3.5 },
      B: { totalStock: 5, reservedStock: 1 },
    } },
    { casePackIds: [], totalStock: 7, reservedStock: 2 },
    { totalStock: 4, reservedStock: 4 },
    { totalStock: 3 },
  ];
  assert.equal(availableStock(mixed[0]), 10.5);
  assert.equal(totalAvailableStock(mixed), 18.5);
  assert.equal(totalAvailableStock([]), 0);
});
