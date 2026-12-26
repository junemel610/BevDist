export const DISTRIBUTOR_CATALOG = [
  {
    id: 'coca-cola', name: 'Coca-Cola', aliases: ['coca cola', 'coca-cola', 'coke'],
    groups: [
      { name: 'Small bottles', products: ['Coke Tall 8oz', 'Royal Tall 8oz', 'Sprite Tall 8oz', 'Coke Mismo', 'Royal Mismo', 'Sprite Mismo'] },
      { name: 'Family bottles', products: ['Coke Kasalo', 'Royal Kasalo', 'Sprite Kasalo', 'C/R/S/ZXL'] },
      { name: 'Juice and water', products: ['Minute Maid', 'Wilkins 500mL', 'Wilkins 1L', 'Wilkins 7L'] },
    ],
  },
  {
    id: 'pepsi', name: 'Pepsi', aliases: ['pepsi', 'pepsico'],
    groups: [
      { name: 'Soft drinks', products: ['Pepsi 8oz', 'Mountain Dew 8oz', 'Mountain Dew 12oz', '7up 7oz', 'Mountain Dew Mega', 'Pepsi Mega', 'Mountain Dew Neon'] },
      { name: 'Energy and sports drinks', products: ['Sting', 'Sting Pet', 'Gatorade', 'Tropicana'] },
    ],
  },
  {
    id: 'asia-brewery', name: 'Asia Brewery', aliases: ['asia brewery', 'asia brewing', 'asia brew'],
    groups: [
      { name: 'Drinks', products: ['Cobra Yellow', 'Cobra Green', 'Cobra Red', 'Cobra Pet', 'Vitamilk', 'Vitachoco'] },
      { name: 'Summit water', products: ['Summit 350mL', 'Summit 500mL', 'Summit 1L'] },
    ],
  },
  {
    id: 'arc', name: 'ARC Product', aliases: ['arc product', 'arc products', 'arc'],
    groups: [{ name: 'Drinks', products: ['RC 8oz', 'Lemon Fruit Soda', 'Root Beer', 'RC Mega', 'Orange Fruit Soda'] }],
  },
  {
    id: 'san-miguel', name: 'San Miguel', aliases: ['san miguel', 'san miguel brewery'],
    groups: [{ name: 'Drinks', products: ['Red Horse 500mL', 'Red Horse 1L', 'Grande', 'San Mig Light', 'San Mig Beer', 'Stallion', 'San Mig Apple', 'Super Strong'] }],
  },
  {
    id: 'magnolia', name: 'Magnolia Product', aliases: ['magnolia', 'magnolia product', 'magnolia products'],
    groups: [{ name: 'Juice drinks', products: ['Mag Apple', 'Mag Lemon', 'Mag Grapes', 'Mag Strawberry'] }],
  },
];

const normalize = value => String(value || '').toLocaleLowerCase().replace(/[^a-z0-9]/g, '');

export function distributorIdForProduct(product) {
  const supplier = String(product?.supplier || '').toLocaleLowerCase();
  return DISTRIBUTOR_CATALOG.find(distributor => distributor.aliases.some(alias => alias === 'arc' ? /\barc\b/.test(supplier) : supplier.includes(alias)))?.id
    || `supplier:${product?.supplierId || normalize(supplier) || 'other'}`;
}

export function findCatalogProduct(name, products, distributorId) {
  const key = normalize(name);
  return products.find(product => distributorIdForProduct(product) === distributorId && normalize(product.name) === key);
}

export function extraProductsForDistributor(products, distributorId) {
  const distributor = DISTRIBUTOR_CATALOG.find(item => item.id === distributorId);
  const names = new Set(distributor?.groups.flatMap(group => group.products.map(normalize)) || []);
  return products.filter(product => distributorIdForProduct(product) === distributorId && !names.has(normalize(product.name)));
}

export function otherDistributorFilters(products) {
  const known = new Set(DISTRIBUTOR_CATALOG.map(item => item.id));
  const labels = new Map();
  products.forEach(product => {
    const id = distributorIdForProduct(product);
    if (!known.has(id) && id !== 'supplier:other') labels.set(id, product.supplier || 'Other distributor');
  });
  return [...labels].map(([id, name]) => ({ id, name }));
}

// Sort a copy so rendering an invoice never changes its saved lines or totals.
export function sortInvoiceProducts(items, products = []) {
  const productsById = new Map(products.map(product => [product.id, product]));
  const ranks = new Map(DISTRIBUTOR_CATALOG.map((distributor, index) => [distributor.id, index]));
  const ranked = items.map((item, index) => {
    const product = productsById.get(item.productId) || item;
    let distributorId = distributorIdForProduct(product);
    if (!product.supplier && !product.supplierId) {
      const name = normalize(item.productName || product.name);
      const catalog = DISTRIBUTOR_CATALOG.find(distributor => distributor.groups.some(group => group.products.some(candidate => normalize(candidate) === name)));
      if (catalog) distributorId = catalog.id;
    }
    // Other suppliers follow the six preferred suppliers, grouped in encounter order.
    if (!ranks.has(distributorId)) ranks.set(distributorId, ranks.size);
    return { item, index, rank: ranks.get(distributorId) };
  });
  return ranked.sort((a, b) => a.rank - b.rank || a.index - b.index).map(entry => entry.item);
}
