import test from 'node:test';
import assert from 'node:assert/strict';
import { DISTRIBUTOR_CATALOG, distributorIdForProduct, findCatalogProduct, otherDistributorFilters } from '../src/components/orders/distributorCatalog.js';

test('distributor selector includes the supplied manufacturers and full product list', () => {
  assert.deepEqual(DISTRIBUTOR_CATALOG.map(item => item.name), ['Coca-Cola', 'Pepsi', 'Asia Brewery', 'ARC Product', 'San Miguel', 'Magnolia Product']);
  assert.equal(DISTRIBUTOR_CATALOG.flatMap(item => item.groups.flatMap(group => group.products)).length, 51);
  const colaProducts = DISTRIBUTOR_CATALOG.find(item => item.id === 'coca-cola').groups.flatMap(group => group.products);
  assert.equal(colaProducts.includes('C/R/S/ZXL'), true);
  for (const retiredName of ['Coke 1.5L', 'Royal 1.5L', 'Sprite 1.5L', 'Coke Zero 1.5L']) {
    assert.equal(colaProducts.includes(retiredName), false);
  }
  const asiaDrinks = DISTRIBUTOR_CATALOG.find(item => item.id === 'asia-brewery').groups.find(group => group.name === 'Drinks').products;
  assert.equal(asiaDrinks.includes('Cobra'), false);
  assert.deepEqual(asiaDrinks.slice(0, 3), ['Cobra Yellow', 'Cobra Green', 'Cobra Red']);
  const sanMiguelDrinks = DISTRIBUTOR_CATALOG.find(item => item.id === 'san-miguel').groups.find(group => group.name === 'Drinks').products;
  assert.equal(sanMiguelDrinks.includes('Super Strong'), true);
});

test('saved supplier spelling variants map to the right distributor and catalog product', () => {
  const products = [
    { id: 'cola', name: 'C/R/S/ZXL', supplier: 'Coca Cola' },
    { id: 'dew', name: 'Mountain Dew Mega', supplier: 'PepsiCo' },
  ];
  assert.equal(distributorIdForProduct(products[0]), 'coca-cola');
  assert.equal(findCatalogProduct('C/R/S/ZXL', products, 'coca-cola').id, 'cola');
  assert.equal(distributorIdForProduct(products[1]), 'pepsi');
});

test('unlisted products remain available under their saved supplier filter', () => {
  const filters = otherDistributorFilters([{ id: 'x', supplierId: 's1', supplier: 'Local Drinks' }]);
  assert.deepEqual(filters, [{ id: 'supplier:s1', name: 'Local Drinks' }]);
});

test('invoice supplier ordering is stable, groups other suppliers last, and does not mutate lines', async () => {
  const { sortInvoiceProducts } = await import('../src/components/orders/distributorCatalog.js');
  const suppliers = ['Local One', 'Magnolia', 'Coke', 'Local Two', 'Pepsi', 'Asia Brew', 'ARC', 'San Miguel', 'Coke', 'Local One'];
  const items = suppliers.map((supplier, id) => ({ id, supplier, quantity: id + 1 }));
  assert.deepEqual(sortInvoiceProducts(items).map(item => item.id), [2, 8, 4, 5, 6, 7, 1, 0, 9, 3]);
  assert.deepEqual(items.map(item => item.id), suppliers.map((_, id) => id));
});

test('historical invoice lines use product IDs and fall back to exact catalog names', async () => {
  const { sortInvoiceProducts } = await import('../src/components/orders/distributorCatalog.js');
  const items = [{ productId: 'p', productName: 'Old custom name' }, { productName: 'Coke Tall 8oz' }, { productName: 'Unknown' }];
  assert.deepEqual(sortInvoiceProducts(items, [{ id: 'p', supplier: 'Pepsi' }]), [items[1], items[0], items[2]]);
});
