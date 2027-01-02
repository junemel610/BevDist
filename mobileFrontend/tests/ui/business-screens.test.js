import React from 'react';
import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { useApp } from '../../src/context/AppContext';
import { confirmAction } from '../../src/utils/confirmAction';
import { exportInvoicePdf, exportInvoiceExcel, printInvoice } from '../../src/components/orders/invoiceExport';
import { appFixture, navigationFixture } from './fixtures';
import { OrdersScreen } from '../../src/screens/OrdersScreen';
import { CustomerProfilesScreen } from '../../src/screens/CustomerProfilesScreen';
import { InventoryScreen } from '../../src/screens/InventoryScreen';
import { exportInventorySummary } from '../../src/components/inventory/inventoryExport';
import { SupplierOrdersScreen } from '../../src/screens/SupplierOrdersScreen';
import { BalancesScreen } from '../../src/screens/BalancesScreen';
import { CustomerCreditsScreen } from '../../src/screens/CustomerCreditsScreen';
import { GCashTransactionsScreen } from '../../src/screens/GCashTransactionsScreen';
import { BankTransferTransactionsScreen } from '../../src/screens/BankTransferTransactionsScreen';
import { DashboardScreen } from '../../src/screens/DashboardScreen';

jest.mock('../../src/context/AppContext', () => ({ useApp: jest.fn() }));
jest.mock('../../src/utils/confirmAction', () => ({ confirmAction: jest.fn(), showAppAlert: jest.fn() }));
jest.mock('../../src/components/inventory/inventoryExport', () => ({ exportInventorySummary: jest.fn() }));
jest.mock('../../src/components/orders/invoiceExport', () => ({ exportInvoicePdf: jest.fn(), exportInvoiceExcel: jest.fn(), printInvoice: jest.fn() }));
let app, navigation;
beforeEach(() => { app = appFixture(); navigation = navigationFixture(); useApp.mockReturnValue(app); });
const confirm = async () => act(async () => { await confirmAction.mock.calls.at(-1)[0].onConfirm(); });

function invoiceScreen(params = {}) { return render(<OrdersScreen navigation={navigation} route={{ params }} />); }
async function selectInvoiceProduct(name = 'Cola') {
  await userEvent.press(screen.getByRole('button', { name: 'Select invoice products' }));
  await userEvent.press(screen.getByRole('button', { name: `Add ${name} to invoice` }));
  await userEvent.press(screen.getByRole('button', { name: 'Done selecting products' }));
}
async function selectExistingInvoiceCustomer() {
  await userEvent.press(screen.getByRole('button', { name: 'Browse saved addresses, paginated list' }));
  await userEvent.press(screen.getAllByText('Ana Store').at(-1));
}

test('invoice product picker filters distributor catalogs and adds saved products to the draft', async () => {
  await invoiceScreen({ openCreateInvoiceToken: 1 });
  expect(screen.getByText("Mila's Store")).toBeOnTheScreen();
  expect(screen.getByText('737 San Diego St')).toBeOnTheScreen();
  expect(screen.getByText('Sampaloc, Manila, 1008')).toBeOnTheScreen();
  expect(screen.getByText('CP 09569569553, TEL: 856-70568')).toBeOnTheScreen();
  expect(screen.getByText('INV:')).toBeOnTheScreen();
  expect(screen.getByText(/^INV-\d{6}-\d{8}$/)).toBeOnTheScreen();
  expect(screen.getByText('QTY')).toBeOnTheScreen();
  expect(screen.getByText('PRICE')).toBeOnTheScreen();
  expect(screen.getAllByText('Grand total').length).toBeGreaterThan(0);
  await userEvent.press(screen.getByRole('button', { name: 'Select invoice products' }));
  expect(screen.getByText('Coke Tall 8oz')).toBeOnTheScreen();
  expect(screen.getAllByText(/Not in inventory yet/).length).toBeGreaterThan(0);
  expect(screen.getByTestId('distributor-filters')).toHaveStyle({ flexGrow: 0, flexShrink: 0, maxHeight: 50 });
  expect(screen.getByRole('button', { name: 'Pepsi distributor filter' })).toHaveStyle({ borderRadius: 999, minHeight: 34 });
  await userEvent.press(screen.getByRole('button', { name: 'Pepsi distributor filter' }));
  expect(screen.getByText('Pepsi 8oz')).toBeOnTheScreen();
  expect(screen.queryByText('Coke Tall 8oz')).toBeNull();
  await userEvent.press(screen.getByRole('button', { name: 'Supplier One distributor filter' }));
  await userEvent.press(screen.getByRole('button', { name: 'Add Cola to invoice' }));
  await userEvent.press(screen.getByRole('button', { name: 'Done selecting products' }));
  expect(screen.getByLabelText('Cola, Case, quantity in cases')).toHaveDisplayValue('0.5');
});

test('catalog product opens inventory setup prefilled with its name and distributor', async () => {
  await invoiceScreen({ openCreateInvoiceToken: 1 });
  await userEvent.press(screen.getByRole('button', { name: 'Select invoice products' }));
  await userEvent.press(screen.getByRole('button', { name: 'Add Coke Tall 8oz to inventory' }));
  expect(navigation.navigate).toHaveBeenCalledWith('Inventory', expect.objectContaining({
    screen: 'InventoryMain',
    params: expect.objectContaining({ setupProduct: { name: 'Coke Tall 8oz', supplier: 'Coca-Cola' } }),
  }));
});

test('inventory opens a catalog product setup with supplier prefilled', async () => {
  await render(<InventoryScreen navigation={navigation} route={{ params: { setupProductToken: 10, setupProduct: { name: 'Coke Tall 8oz', supplier: 'Coca-Cola' } } }} />);
  expect(await screen.findByLabelText('Product name')).toHaveDisplayValue('Coke Tall 8oz');
  expect(await screen.findByLabelText('Supplier name')).toHaveDisplayValue('Coca-Cola');
});

test('unpriced saved catalog products must be priced before they can enter an invoice', async () => {
  app.products[0].casePrices.B = null;
  await invoiceScreen({ openCreateInvoiceToken: 1 });
  await userEvent.press(screen.getByRole('button', { name: 'Select invoice products' }));
  expect(screen.getByText('Selling price not set · 8 available')).toBeOnTheScreen();
  const setPrice = screen.getByRole('button', { name: 'Set price and stock for Cola in inventory' });
  expect(setPrice).toBeOnTheScreen();
  await userEvent.press(setPrice);
  expect(navigation.navigate).toHaveBeenCalledWith('Inventory', expect.objectContaining({
    params: expect.objectContaining({ setupProduct: expect.objectContaining({ productId: 'product-1' }) }),
  }));
});

test('invoice quantity is typable, rejects quarter cases and overstock, and creates only after confirmation', async () => {
  await invoiceScreen({ openCreateInvoiceToken: 1 });
  await selectExistingInvoiceCustomer();
  await selectInvoiceProduct();
  const input = screen.getByLabelText('Cola, Case, quantity in cases');
  await fireEvent.changeText(input, '0.25');
  expect(screen.getByText('Use half-case steps: 0.5, 1, 1.5…')).toBeOnTheScreen();
  expect(screen.getAllByRole('button', { name: 'Create invoice', exact: true }).at(-1)).toBeDisabled();
  await fireEvent.changeText(input, '9');
  expect(screen.getByText('Only 8 cases available.')).toBeOnTheScreen();
  await fireEvent.changeText(input, '1.5');
  await userEvent.press(screen.getAllByRole('button', { name: 'Create invoice', exact: true }).at(-1));
  expect(app.createOrder).not.toHaveBeenCalled();
  expect(screen.getAllByText('Grand total').length).toBeGreaterThan(0);
  await userEvent.press(screen.getAllByRole('button', { name: 'Create invoice', exact: true }).at(-1));
  expect(app.createOrder).toHaveBeenCalledWith(app.customers[0], [expect.objectContaining({ quantity: 1.5, packId: 'B' })], []);
});

test('invoice confirmation separates grand total and round-up from the product price', async () => {
  app.products[0].casePrices.B = 200.2;
  await invoiceScreen({ openCreateInvoiceToken: 1 });
  await selectExistingInvoiceCustomer();
  await selectInvoiceProduct();
  await fireEvent.changeText(screen.getByLabelText('Cola, Case, quantity in cases'), '1');
  await userEvent.press(screen.getAllByRole('button', { name: 'Create invoice', exact: true }).at(-1));
  expect(screen.getAllByText('Grand total').length).toBeGreaterThan(0);
  expect(screen.getByText('₱201.00')).toBeOnTheScreen();
  expect(screen.getByText('Round-up adjustment · +₱0.80')).toBeOnTheScreen();
  expect(screen.queryByText(/0 deposits added/)).toBeNull();
  expect(screen.queryByText(/0 returns deducted/)).toBeNull();
});

test('dispatched invoice details open a zero-valued oldest-first single payment form', async () => {
  app.orders[0] = { ...app.orders[0], deliveryStatus: 'delivered', remainingBalance: 150 };
  app.balances[0] = { ...app.balances[0], deliveryStatus: 'delivered' };
  await invoiceScreen();
  await userEvent.press(screen.getByRole('button', { name: /View details/ }));
  await userEvent.press(screen.getByRole('button', { name: 'Record payment' }));
  expect(screen.getByLabelText('Payment received in pesos')).toHaveDisplayValue('0');
  expect(screen.getByText(/oldest dispatched invoices first/)).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText('Payment received in pesos'), '200');
  await userEvent.press(screen.getByRole('radio', { name: 'GCash' }));
  await userEvent.press(screen.getByRole('button', { name: 'Record payment' }));
  expect(app.recordCustomerPayment).not.toHaveBeenCalled();
  await confirm();
  expect(app.recordCustomerPayment).toHaveBeenCalledWith({ id: 'customer-1' }, 200, 'GCash');
});

test('invoice screen opens a balance-selected invoice directly', async () => {
  await invoiceScreen({ openInvoiceId: 'invoice-1' });
  expect(await screen.findByText('Customer details')).toBeOnTheScreen();
  expect(screen.getAllByText('INV-001').length).toBeGreaterThan(0);
});

test('new invoice adds the selected customer’s dispatched balance as one previous-balance line', async () => {
  app.orders[0] = { ...app.orders[0], deliveryStatus: 'delivered', deliveredDate: '2026-10-24' };
  app.balances[0] = { ...app.balances[0], deliveryStatus: 'delivered' };
  await invoiceScreen({ openCreateInvoiceToken: 1 });
  await userEvent.press(screen.getByRole('button', { name: 'Browse saved addresses, paginated list' }));
  await userEvent.press(screen.getAllByText('Ana Store').at(-1));
  expect(screen.getByText('Previous remaining balance included')).toBeOnTheScreen();
  expect(screen.getByText('Previous remaining balance')).toBeOnTheScreen();
  expect(screen.getByText("1 dispatched invoice · ₱150 is added to this invoice's grand total. The earlier invoices stay in history.")).toBeOnTheScreen();
  expect(screen.getByText('Grand total · includes balance')).toBeOnTheScreen();
  expect(screen.getAllByText('₱150').length).toBeGreaterThan(0);
});

test('completed invoice shows delivery and hides payment and edit actions', async () => {
  app.orders[0] = { ...app.orders[0], status: 'completed', deliveryStatus: 'delivered' };
  app.balances[0] = { ...app.balances[0], amountPaid: 200, remainingBalance: 0, status: 'paid' };
  await invoiceScreen();
  expect(screen.getByText('Dispatched')).toBeOnTheScreen();
  await userEvent.press(screen.getByRole('button', { name: /View details/ }));
  expect(screen.queryByRole('button', { name: 'Record payment' })).not.toBeOnTheScreen();
  expect(screen.queryByText('Edit invoice')).not.toBeOnTheScreen();
});

test('customer editor validates name and confirms before saving a new profile', async () => {
  await render(<CustomerProfilesScreen />);
  await userEvent.press(screen.getByRole('button', { name: 'Add customer' }));
  await userEvent.press(screen.getByRole('button', { name: 'Save profile' }));
  expect(screen.getByText('Enter a customer name.')).toBeOnTheScreen();
  await userEvent.type(screen.getByLabelText('Customer name, required'), 'Ben Store');
  await userEvent.press(screen.getByRole('button', { name: 'Save profile' }));
  expect(app.saveCustomer).not.toHaveBeenCalled();
  await confirm();
  expect(app.saveCustomer).toHaveBeenCalledWith(expect.objectContaining({ name: 'Ben Store' }));
});

test('customer editor blocks a name that already belongs to another profile', async () => {
  await render(<CustomerProfilesScreen />);
  await userEvent.press(screen.getByRole('button', { name: 'Add customer' }));
  await userEvent.type(screen.getByLabelText('Customer name, required'), ' ana STORE ');
  await userEvent.press(screen.getByRole('button', { name: 'Save profile' }));
  expect(screen.getByText('Ana Store already exists. Edit that customer profile instead.')).toBeOnTheScreen();
  expect(confirmAction).not.toHaveBeenCalled();
  expect(app.saveCustomer).not.toHaveBeenCalled();
});

test('invoice creation blocks a duplicate new customer and directs the user to existing profiles', async () => {
  await invoiceScreen({ openCreateInvoiceToken: 1 });
  await selectInvoiceProduct();
  await userEvent.press(screen.getByRole('button', { name: 'New customer' }));
  await userEvent.type(screen.getByLabelText('Invoice address, required'), ' ana store ');
  await fireEvent.changeText(screen.getByLabelText('Cola, Case, quantity in cases'), '0.5');
  expect(screen.getByText('Ana Store already exists. Choose Existing customer and select this profile.')).toBeOnTheScreen();
  expect(screen.getAllByRole('button', { name: 'Create invoice', exact: true }).at(-1)).toBeDisabled();
  expect(app.saveCustomer).not.toHaveBeenCalled();
  expect(app.createOrder).not.toHaveBeenCalled();
});

test('dashboard and inventory display the same available cases, independent of search filters', async () => {
  app.products.push({ ...app.products[0], id: 'product-2', name: 'Water', stockByCasePack: { B: { totalStock: 4, reservedStock: 1.5 } } });
  const dashboard = await render(<DashboardScreen navigation={navigation} />);
  expect(screen.getByText('Total Available Stock')).toBeOnTheScreen();
  expect(screen.getByText('10 1/2 cases')).toBeOnTheScreen();
  await dashboard.unmount();
  await render(<InventoryScreen />);
  expect(screen.getByText('Total Available Stock')).toBeOnTheScreen();
  expect(screen.getByText('10 1/2 cases')).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText('Search inventory by product or supplier'), 'missing');
  expect(screen.getByText('10 1/2 cases')).toBeOnTheScreen();
});

test('inventory search filters products and Edit opens labelled stock/price fields', async () => {
  await render(<InventoryScreen />);
  await userEvent.press(screen.getByRole('button', { name: 'Edit Cola inventory' }));
  expect(screen.getByLabelText('Case quantity in cases')).toHaveDisplayValue('10');
  expect(screen.getByLabelText('Case selling price per case in pesos')).toHaveDisplayValue('100');
  await fireEvent.changeText(screen.getByLabelText('Stock count reason'), 'Count correction');
  await userEvent.press(screen.getByRole('button', { name: 'Save changes' }));
  expect(app.updateProductInventory).not.toHaveBeenCalled();
  await confirm();
  expect(app.updateProductInventory).toHaveBeenCalledWith('product-1', expect.objectContaining({ stockReason: 'Count correction' }), app.products[0]);
});

test('inventory card separates case stock, selling price, and supplier cost without repeating its stock status', async () => {
  app.products[0] = {
    ...app.products[0],
    name: 'Gatorade',
    supplier: 'Pepsi',
    casePrices: { B: 311 },
    supplierCosts: { B: 291 },
    stockByCasePack: { B: { totalStock: 0, reservedStock: 0, lowStockThreshold: 3 } },
  };
  await render(<InventoryScreen />);

  expect(screen.getByText('Gatorade')).toBeOnTheScreen();
  expect(screen.getAllByText('Pepsi').length).toBeGreaterThan(0);
  expect(screen.getByText('Case')).toBeOnTheScreen();
  expect(screen.getByLabelText(/Case\. Out of stock\. 0 available, 0 reserved, 0 total\. Low-stock warning at 3 cases\. Selling price .*supplier cost/)).toBeOnTheScreen();
  expect(screen.getByText('Stock')).toBeOnTheScreen();
  expect(screen.getByText('0 available · 0 reserved · 0 total')).toBeOnTheScreen();
  expect(screen.getByText('Low-stock warning at 3 cases')).toBeOnTheScreen();
  expect(screen.getByText('Selling price')).toBeOnTheScreen();
  expect(screen.getByText('₱311 / case')).toBeOnTheScreen();
  expect(screen.getByText('Supplier cost')).toBeOnTheScreen();
  expect(screen.getByText('₱291 / case')).toBeOnTheScreen();
});

test('split payments preview remaining balance and send one combined request', async () => {
  app.balances[0] = { ...app.balances[0], deliveryStatus: 'delivered' };
  await render(<BalancesScreen navigation={navigation} />);
  await userEvent.press(screen.getByRole('button', { name: /Record customer payment/ }));
  await userEvent.press(screen.getByRole('radio', { name: 'Split Payment' }));
  await fireEvent.changeText(screen.getByLabelText('Cash amount in pesos'), '40');
  await userEvent.press(screen.getByRole('button', { name: 'Record payment', exact: true }));
  expect(screen.getByText(/at least two payment methods/)).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText('GCash amount in pesos'), '30');
  await fireEvent.changeText(screen.getByLabelText('Bank Transfer amount in pesos'), '30');
  expect(screen.getByText('Remaining after payment')).toBeOnTheScreen();
  expect(screen.getByText('₱50')).toBeOnTheScreen();
  await userEvent.press(screen.getByRole('button', { name: 'Record payment', exact: true }));
  await confirm();
  expect(app.recordSplitCustomerPayment).toHaveBeenCalledWith({ id: 'customer-1' }, [
    { method: 'Cash', amountReceived: 40 }, { method: 'GCash', amountReceived: 30 }, { method: 'Bank Transfer', amountReceived: 30 },
  ]);
  expect(app.recordCustomerPayment).not.toHaveBeenCalled();
});

test('balances open payments at zero and prevent a zero-value submission', async () => {
  app.balances[0] = { ...app.balances[0], deliveryStatus: 'delivered' };
  await render(<BalancesScreen navigation={navigation} />);
  await userEvent.press(screen.getByRole('button', { name: /Record customer payment/ }));
  expect(screen.getByLabelText('Payment received in pesos')).toHaveDisplayValue('0');
  await userEvent.press(screen.getByRole('button', { name: 'Record payment', exact: true }));
  expect(screen.getByText(/Enter an amount above/)).toBeOnTheScreen();
  expect(app.recordCustomerPayment).not.toHaveBeenCalled();
});

test('balance records hide due dates and open the selected invoice', async () => {
  await render(<BalancesScreen navigation={navigation} />);
  expect(screen.queryByText(/Due 2099/)).toBeNull();
  expect(screen.queryByRole('button', { name: /Overdue/ })).toBeNull();
  await userEvent.press(screen.getByRole('button', { name: 'View invoice INV-001, balance ₱150' }));
  expect(navigation.navigate).toHaveBeenCalledWith('Invoices', {
    screen: 'InvoicesMain',
    params: { openInvoiceId: 'invoice-1' },
  });
});

test('cancelled invoices appear in the Balance page cancelled filter', async () => {
  app.orders[0] = { ...app.orders[0], status: 'cancelled' };
  app.balances[0] = { ...app.balances[0], status: 'unpaid', remainingBalance: 0 };
  await render(<BalancesScreen navigation={navigation} />);
  await userEvent.press(screen.getByRole('button', { name: 'Cancelled, 1 balance' }));
  expect(screen.getByText('Ana Store')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'View invoice INV-001' })).toBeOnTheScreen();
  expect(screen.getAllByText('Cancelled').length).toBeGreaterThan(0);
});

test('customer credits are searchable and balances link to the full list', async () => {
  app.customerCredits = { 'customer:customer-1': 75 };
  const rendered = await render(<BalancesScreen navigation={navigation} />);
  await userEvent.press(screen.getByRole('button', { name: /View 1 customer/ }));
  expect(navigation.navigate).toHaveBeenCalledWith('CustomerCredits');
  await rendered.unmount();
  await render(<CustomerCreditsScreen />);
  expect(screen.getByText('Ana Store')).toBeOnTheScreen();
  await userEvent.type(screen.getByLabelText('Search customer credits'), 'missing');
  expect(screen.getByText('No matching customers.')).toBeOnTheScreen();
});

test('GCash page excludes other methods and reconciles allocated and unallocated receipts', async () => {
  app.payments = [
    { id: 'g', customerId: 'customer-1', date: '2026-10-24', method: 'GCash', amountReceived: 120, allocations: [{ invoiceId: 'ig', amountApplied: 100 }] },
    { id: 'g2', customerId: 'customer-1', date: '2026-10-25', method: 'GCash', amountReceived: 50, allocations: [] },
    { id: 'c', customerId: 'other', date: '2026-10-24', method: 'Cash', amountReceived: 10, allocations: [{ invoiceId: 'ic', amountApplied: 10 }] },
  ];
  app.paymentTransactions = [
    { id: 'g:ig', customerName: 'GCash customer', invoiceNumber: 'INV-G', date: '2026-10-24', method: 'GCash', amountApplied: 100, amountReceived: 120, excess: 20 },
    { id: 'c:ic', customerName: 'Cash customer', invoiceNumber: 'INV-C', date: '2026-10-24', method: 'Cash', amountApplied: 10, amountReceived: 10, excess: 0 },
  ];
  await render(<GCashTransactionsScreen />);
  expect(screen.getByText('GCash customer')).toBeOnTheScreen();
  expect(screen.queryByText('Cash customer')).not.toBeOnTheScreen();
  expect(screen.getByText('₱20 excess payment')).toBeOnTheScreen();
  expect(screen.getByText('₱50 excess payment')).toBeOnTheScreen();
  expect(screen.getByText(/No invoice allocation/)).toBeOnTheScreen();
  expect(screen.getByLabelText('Total Payments Received: ₱170')).toBeOnTheScreen();
  expect(screen.queryByText('Invoice Payments', { exact: true })).not.toBeOnTheScreen();
  expect(screen.getByLabelText('Excess Payments: ₱70')).toBeOnTheScreen();
});

test('Balance Tracker opens Bank Transfer history and counts a multi-invoice receipt once', async () => {
  app.payments = [
    { id: 'bank', customerId: 'customer-1', date: '2026-10-24', method: 'Bank Transfer', amountReceived: 120, allocations: [{ invoiceId: 'i1', amountApplied: 40 }, { invoiceId: 'i2', amountApplied: 60 }] },
    { id: 'gcash', customerId: 'other', date: '2026-10-24', method: 'GCash', amountReceived: 50, allocations: [{ invoiceId: 'ig', amountApplied: 50 }] },
  ];
  app.paymentTransactions = [
    { id: 'bank:i1', customerName: 'Bank customer', invoiceNumber: 'INV-BANK-1', date: '2026-10-24', method: 'Bank Transfer', amountApplied: 40, amountReceived: 40, excess: 0 },
    { id: 'bank:i2', customerName: 'Bank customer', invoiceNumber: 'INV-BANK-2', date: '2026-10-24', method: 'Bank Transfer', amountApplied: 60, amountReceived: 80, excess: 20 },
    { id: 'gcash:ig', customerName: 'GCash customer', invoiceNumber: 'INV-GCASH', date: '2026-10-24', method: 'GCash', amountApplied: 50, amountReceived: 50, excess: 0 },
  ];
  const rendered = await render(<BalancesScreen navigation={navigation} />);
  await userEvent.press(screen.getByRole('button', { name: 'Open Bank Transfer transactions' }));
  expect(navigation.navigate).toHaveBeenCalledWith('BankTransferTransactions');
  await rendered.unmount();
  await render(<BankTransferTransactionsScreen />);
  expect(screen.getByText('Bank Transfer transactions')).toBeOnTheScreen();
  expect(screen.getAllByText('Bank customer')).toHaveLength(2);
  expect(screen.queryByText('GCash customer')).toBeNull();
  expect(screen.getByText('₱20 excess payment')).toBeOnTheScreen();
  expect(screen.getByLabelText('Total Payments Received: ₱120')).toBeOnTheScreen();
  expect(screen.queryByText('Invoice Payments', { exact: true })).not.toBeOnTheScreen();
  expect(screen.getByLabelText('Excess Payments: ₱20')).toBeOnTheScreen();
});

test('dashboard shows payment methods and quick create opens the invoice modal route', async () => {
  await render(<DashboardScreen navigation={navigation} />);
  expect(screen.getByText('Sales today')).toBeOnTheScreen();
  expect(screen.getByText("Today's invoice value and cash received")).toBeOnTheScreen();
  expect(screen.getByText('Payments today')).toBeOnTheScreen();
  for (const method of ['Cash','GCash','Bank Transfer']) expect(screen.getByText(method)).toBeOnTheScreen();
  await userEvent.press(screen.getByRole('button', { name: /Create Invoice/ }));
  expect(navigation.navigate).toHaveBeenCalledWith('Invoices', expect.objectContaining({ screen: 'InvoicesMain', params: expect.objectContaining({ openCreateInvoiceToken: expect.any(Number) }) }));
});

test('purchase validates empty orders before creating a receipt', async () => {
  await render(<SupplierOrdersScreen />);
  await userEvent.press(screen.getByRole('button', { name: 'Create purchase', exact: true }));
  await userEvent.press(screen.getByRole('button', { name: 'Select supplier Supplier One' }));
  await userEvent.press(screen.getByRole('button', { name: /Save purchase|Save order/ }));
  expect(screen.getByText('Add at least one product line before saving.')).toBeOnTheScreen();
  expect(app.addRestockRecord).not.toHaveBeenCalled();
});

test('invoice and purchase create actions open modals from the page header', async () => {
  await invoiceScreen();
  await userEvent.press(screen.getByRole('button', { name: 'Create invoice' }));
  expect(screen.getByText("Mila's Store")).toBeOnTheScreen();
  await userEvent.press(screen.getByRole('button', { name: 'Close create invoice' }));

  const rendered = await render(<SupplierOrdersScreen />);
  expect(screen.getByText('Purchase history')).toBeOnTheScreen();
  await userEvent.press(screen.getByRole('button', { name: 'Create purchase', exact: true }));
  expect(screen.getByLabelText(/Order number ORD-\d{6}-\d{8}/)).toBeOnTheScreen();
  expect(screen.getByText('Purchase', { exact: true })).toBeOnTheScreen();
  expect(screen.getAllByText('Products received').length).toBeGreaterThan(0);
  expect(screen.getAllByText('Net cost').length).toBeGreaterThan(0);
  expect(screen.queryByText('Recent purchases')).toBeNull();
  expect(screen.getByRole('button', { name: 'Save purchase' })).toBeOnTheScreen();
  await userEvent.press(screen.getByRole('button', { name: 'Close create purchase', exact: true }));
  await userEvent.press(screen.getByRole('button', { name: 'Discard purchase', exact: true }));
  expect(screen.getByText('Purchase history')).toBeOnTheScreen();
  await rendered.unmount();
});

test('purchase history filters by custom dates and supplier and opens matching order details', async () => {
  app.restockRecords = [
    { id: 'history-pepsi', orderNumber: 'SUP-00000001', supplier: 'Pepsi', date: '2026-10-24', items: [{ productName: 'Pepsi 8oz', packLabel: 'Case', quantity: 1, unitCost: 172 }], returnedCases: [], netCost: 172 },
    { id: 'history-other', orderNumber: 'SUP-00000002', supplier: 'Supplier One', date: '2026-11-02', items: [{ productName: 'Cola', packLabel: 'Case', quantity: 1, unitCost: 80 }], returnedCases: [], netCost: 80 },
  ];
  await render(<SupplierOrdersScreen />);
  await userEvent.press(screen.getByRole('button', { name: 'Date range' }));
  await fireEvent.changeText(screen.getByLabelText('Order history start date'), '2026-10-01');
  await fireEvent.changeText(screen.getByLabelText('Order history end date'), '2026-10-31');
  await userEvent.press(screen.getByRole('button', { name: 'Pepsi' }));
  expect(screen.getByText('1 matching purchase')).toBeOnTheScreen();
  expect(screen.getAllByText('Pepsi').length).toBeGreaterThan(0);
  expect(screen.queryByRole('button', { name: 'View Supplier One purchase from 2026-11-02' })).toBeNull();
  await userEvent.press(screen.getByRole('button', { name: 'View Pepsi purchase from 2026-10-24' }));
  expect(screen.getByText('Pepsi 8oz')).toBeOnTheScreen();
});

test('saved supplier cost prefills an order and remains independently editable', async () => {
  app.products[0].supplierCosts = { B: 72 };
  await render(<SupplierOrdersScreen />);
  await userEvent.press(screen.getByRole('button', { name: 'Create purchase', exact: true }));
  await userEvent.press(screen.getByRole('button', { name: 'Select supplier Supplier One' }));
  await userEvent.press(screen.getByRole('button', { name: 'Add product' }));
  await userEvent.press(screen.getByRole('button', { name: /Cola/ }));
  const cost = screen.getByLabelText('Cola supplier cost per case in pesos');
  expect(cost).toHaveDisplayValue('72');
  await fireEvent.changeText(cost, '80');
  await fireEvent.changeText(screen.getByLabelText('Cola quantity in cases'), '1');
  await userEvent.press(screen.getByRole('button', { name: /Save purchase|Save order/ }));
  await confirm();
  expect(app.addRestockRecord).toHaveBeenCalledWith(app.suppliers[0], [expect.objectContaining({ unitCost: 80, quantity: 1 })], [], []);
});

test('dispatch and cancellation each require confirmation before changing an invoice', async () => {
  app.balances[0] = { ...app.balances[0], amountPaid: 0, remainingBalance: 200 };
  await invoiceScreen();
  await userEvent.press(screen.getByRole('button', { name: /View details/ }));
  await userEvent.press(screen.getByText('Dispatch invoice', { exact: true }));
  expect(app.updateOrderStatus).not.toHaveBeenCalled();
  await confirm();
  expect(app.updateOrderStatus).toHaveBeenCalledWith('invoice-1', 'completed');
  await userEvent.press(screen.getByRole('button', { name: /View details/ }));
  await userEvent.press(screen.getByText('Cancel invoice', { exact: true }));
  expect(app.updateOrderStatus).toHaveBeenCalledTimes(1);
  await confirm();
  expect(app.updateOrderStatus).toHaveBeenLastCalledWith('invoice-1', 'cancelled');
});

test('invoice deposit and return rows switch type and submit the chosen amount correctly', async () => {
  await invoiceScreen({ openCreateInvoiceToken: 1 });
  await selectInvoiceProduct();
  await fireEvent.changeText(screen.getByLabelText('Cola, Case, quantity in cases'), '1');
  await userEvent.press(screen.getByRole('button', { name: 'Add deposit or return line' }));
  expect(screen.getByLabelText('Adjustment item 1')).toBeOnTheScreen();
  expect(screen.getByText('What container or item?')).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText('Container or item name, row 1'), 'Bottle crate');
  await userEvent.press(screen.getByRole('button', { name: 'Deposit, row 1' }));
  await userEvent.press(screen.getByRole('button', { name: 'Add half a case to deposit or return row 1' }));
  expect(screen.getByLabelText('Deposited cases, row 1')).toHaveDisplayValue('1');
  await userEvent.press(screen.getByRole('button', { name: 'Remove half a case from deposit or return row 1' }));
  await userEvent.press(screen.getByRole('button', { name: 'Add half a case to deposit or return row 1' }));
  await fireEvent.changeText(screen.getByLabelText('Deposit per case, row 1'), '20');
  expect(screen.getAllByText('₱120')).toHaveLength(3);
  await userEvent.press(screen.getAllByRole('button', { name: 'Create invoice', exact: true }).at(-1));
  await confirm();
  expect(app.createOrder).toHaveBeenCalledWith(app.customers[0], expect.any(Array), [{ kind: 'deposit', type: 'Bottle crate', quantity: 1, amountPerCase: 20 }]);
});

test('purchase accepts half cases, confirms saving and opens historical details', async () => {
  app.restockRecords = [{ id: 'history-1', supplier: 'Supplier One', date: '2026-10-24', items: [{ productName: 'Historic Cola', packLabel: 'A', quantity: 1, unitCost: 80 }], returnedCases: [], netCost: 80 }];
  await render(<SupplierOrdersScreen />);
  await userEvent.press(screen.getByRole('button', { name: 'Create purchase', exact: true }));
  await userEvent.press(screen.getByRole('button', { name: 'Select supplier Supplier One' }));
  await userEvent.press(screen.getByRole('button', { name: 'Add product' }));
  await userEvent.press(screen.getByRole('button', { name: /Cola/ }));
  await fireEvent.changeText(screen.getByLabelText('Cola quantity in cases'), '0.5');
  await fireEvent.changeText(screen.getByLabelText('Cola supplier cost per case in pesos'), '80');
  await userEvent.press(screen.getByRole('button', { name: /Save purchase|Save order/ }));
  expect(app.addRestockRecord).not.toHaveBeenCalled();
  await confirm();
  expect(app.addRestockRecord).toHaveBeenCalledWith(app.suppliers[0], [expect.objectContaining({ quantity: 0.5, unitCost: 80, packId: 'B' })], [], []);
  await userEvent.press(screen.getByRole('button', { name: 'View Supplier One purchase from 2026-10-24' }));
  expect(screen.getByText('Historic Cola')).toBeOnTheScreen();
  await userEvent.press(screen.getByRole('button', { name: 'Close purchase details' }));
  expect(screen.queryByText('Historic Cola')).not.toBeOnTheScreen();
});

test('zero-stock products can be deleted only after explicit confirmation', async () => {
  app.products[0].stockByCasePack.B = { totalStock: 0, reservedStock: 0 };
  await render(<InventoryScreen />);
  await userEvent.press(screen.getByRole('button', { name: 'Edit Cola inventory' }));
  await userEvent.press(screen.getByRole('button', { name: 'Delete', exact: true }));
  expect(app.deleteProduct).not.toHaveBeenCalled();
  await confirm();
  expect(app.deleteProduct).toHaveBeenCalledWith('product-1');
});

test('invoice preview routes PDF and Excel actions to the selected invoice exporter', async () => {
  await invoiceScreen();
  await userEvent.press(screen.getByRole('button', { name: /View details/ }));
  expect(screen.getByText('4.25 × 5.00 in · Portrait')).toBeOnTheScreen();
  await userEvent.press(screen.getByRole('button', { name: 'Change invoice paper size' }));
  await userEvent.press(screen.getByRole('button', { name: 'Paper size: Medium' }));
  expect(screen.getByText('4.25 × 5.50 in · Portrait')).toBeOnTheScreen();
  await userEvent.press(screen.getByRole('button', { name: 'Export INV-001 as PDF' }));
  expect(exportInvoicePdf).toHaveBeenCalledWith(expect.objectContaining({ id: 'invoice-1' }), expect.objectContaining({ orderId: 'invoice-1' }), app.products, 'medium');
  expect(app.markInvoicePrinted).toHaveBeenCalledWith('invoice-1');
  await userEvent.press(screen.getByRole('button', { name: 'Export INV-001 as Excel' }));
  expect(exportInvoiceExcel).toHaveBeenCalledWith(expect.objectContaining({ id: 'invoice-1' }), expect.any(Object), app.products);
});

test('inventory filters expose their selected state and search can be cleared', async () => {
  app.products[0].stockByCasePack.B.totalStock = 30;
  await render(<InventoryScreen />);
  await userEvent.press(screen.getByRole('button', { name: /^In stock/ }));
  expect(screen.getByRole('button', { name: /^In stock/, selected: true })).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText('Search inventory by product or supplier'), 'missing');
  expect(screen.queryByRole('button', { name: 'Edit Cola inventory' })).not.toBeOnTheScreen();
  await userEvent.press(screen.getByRole('button', { name: 'Clear search' }));
  expect(screen.getByRole('button', { name: 'Edit Cola inventory' })).toBeOnTheScreen();
});

test('outstanding dispatch filters exclude paid/cancelled invoices and reset when type changes', async () => {
  const base = app.orders[0];
  app.orders = [
    { ...base, id: 'pending', invoiceNumber: 'INV-PENDING', deliveryStatus: 'pending' },
    { ...base, id: 'sent', invoiceNumber: 'INV-SENT', deliveryStatus: 'delivered' },
    { ...base, id: 'paid', invoiceNumber: 'INV-PAID', deliveryStatus: 'delivered' },
    { ...base, id: 'cancelled', invoiceNumber: 'INV-CANCELLED', status: 'cancelled' },
  ];
  app.balances = [{ ...app.balances[0], orderId: 'paid', remainingBalance: 0, amountPaid: 200 }];
  await invoiceScreen();
  expect(screen.queryByRole('button', { name: 'All Outstanding' })).toBeNull();
  await userEvent.press(screen.getByRole('button', { name: /^Outstanding,/ }));
  expect(screen.getByRole('button', { name: 'All Outstanding' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByText('INV-PENDING')).toBeOnTheScreen();
  expect(screen.getByText('INV-SENT')).toBeOnTheScreen();
  expect(screen.queryByText('INV-PAID')).toBeNull();
  expect(screen.queryByText('INV-CANCELLED')).toBeNull();
  await userEvent.press(screen.getByRole('button', { name: 'Dispatched', exact: true }));
  expect(screen.queryByText('INV-PENDING')).toBeNull();
  expect(screen.getByText('INV-SENT')).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText('Search invoices by invoice number or customer'), 'PENDING');
  expect(screen.queryByText('INV-SENT')).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('Search invoices by invoice number or customer'), '');
  expect(screen.getByText('INV-SENT')).toBeOnTheScreen();
  await userEvent.press(screen.getByRole('button', { name: 'Date range', exact: true }));
  await fireEvent.changeText(screen.getByLabelText('Invoice date start'), '2026-10-25');
  expect(screen.queryByText('INV-SENT')).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('Invoice date start'), '2026-10-24');
  await fireEvent.changeText(screen.getByLabelText('Invoice date end'), '2026-10-24');
  expect(screen.getByText('INV-SENT')).toBeOnTheScreen();
  await userEvent.press(screen.getByRole('button', { name: 'Not Dispatched', exact: true }));
  expect(screen.getByText('INV-PENDING')).toBeOnTheScreen();
  expect(screen.queryByText('INV-SENT')).toBeNull();
  await userEvent.press(screen.getByRole('button', { name: /^All invoices,/ }));
  expect(screen.queryByRole('button', { name: 'All Outstanding' })).toBeNull();
  await userEvent.press(screen.getByRole('button', { name: /^Outstanding,/ }));
  expect(screen.getByRole('button', { name: 'All Outstanding' }).props.accessibilityState.selected).toBe(true);
});

test('invoice details and the editing draft group selected products by supplier', async () => {
  const template = app.products[0];
  app.products = [
    { ...template, id: 'm', name: 'Magnolia custom', supplier: 'Magnolia' },
    { ...template, id: 'p', name: 'Pepsi custom', supplier: 'Pepsi' },
    { ...template, id: 'c', name: 'Coke custom', supplier: 'Coke' },
  ];
  app.orders[0].items = app.products.map(product => ({ ...app.orders[0].items[0], productId: product.id, productName: product.name }));
  await invoiceScreen({ openInvoiceId: 'invoice-1' });
  expect(screen.getAllByText(/^(Magnolia|Pepsi|Coke) custom$/).map(node => node.props.children)).toEqual(['Coke custom', 'Pepsi custom', 'Magnolia custom']);
  await userEvent.press(screen.getByText('Edit invoice'));
  expect(screen.getAllByLabelText(/custom, .*quantity in cases/).map(node => node.props.accessibilityLabel.split(',')[0])).toEqual(['Coke custom', 'Pepsi custom', 'Magnolia custom']);
});


test('new invoice draft reorders selected products as products are added', async () => {
  const template = app.products[0];
  app.products = [
    { ...template, id: 'm', name: 'Magnolia custom', supplier: 'Magnolia' },
    { ...template, id: 'p', name: 'Pepsi custom', supplier: 'Pepsi' },
    { ...template, id: 'c', name: 'Coke custom', supplier: 'Coke' },
  ];
  await invoiceScreen({ openCreateInvoiceToken: 1 });
  await selectInvoiceProduct('Magnolia custom');
  await selectInvoiceProduct('Pepsi custom');
  await selectInvoiceProduct('Coke custom');
  const quantities = screen.getAllByLabelText(/custom, .*quantity in cases/);
  expect(quantities.map(node => node.props.accessibilityLabel.split(',')[0])).toEqual(['Coke custom', 'Pepsi custom', 'Magnolia custom']);
  await fireEvent.changeText(quantities[0], '2');
  expect(screen.getAllByLabelText(/custom, .*quantity in cases/).map(node => node.props.accessibilityLabel.split(',')[0])).toEqual(['Coke custom', 'Pepsi custom', 'Magnolia custom']);
});


test('printing filters combine with dispatch, search and payment status', async () => {
  const base = app.orders[0];
  app.orders = [
    { ...base, id:'printed', invoiceNumber:'INV-PRINTED', printed:true, deliveryStatus:'delivered' },
    { ...base, id:'unprinted', invoiceNumber:'INV-UNPRINTED', printed:false, deliveryStatus:'delivered' },
    { ...base, id:'pending', invoiceNumber:'INV-PENDING', printed:true, deliveryStatus:'pending' },
  ];
  app.balances = [];
  await invoiceScreen();
  await userEvent.press(screen.getByRole('button', { name:'Printing status: Printed' }));
  expect(screen.getByText('INV-PRINTED')).toBeOnTheScreen();
  expect(screen.queryByText('INV-UNPRINTED')).toBeNull();
  await userEvent.press(screen.getByRole('button', { name:/^Outstanding,/ }));
  await userEvent.press(screen.getByRole('button', { name:'Dispatched', exact:true }));
  expect(screen.queryByText('INV-PENDING')).toBeNull();
  await userEvent.press(screen.getByRole('button', { name:'Printing status: Not Printed' }));
  expect(screen.getByText('INV-UNPRINTED')).toBeOnTheScreen();
  expect(screen.queryByText('INV-PRINTED')).toBeNull();
  await fireEvent.changeText(screen.getByLabelText('Search invoices by invoice number or customer'), 'missing');
  expect(screen.queryByText('INV-UNPRINTED')).toBeNull();
});

test('failed invoice export does not mark printed', async () => {
  exportInvoicePdf.mockRejectedValueOnce(new Error('Export blocked'));
  await invoiceScreen();
  await userEvent.press(screen.getByRole('button', { name:/View details/ }));
  await userEvent.press(screen.getByRole('button', { name:'Export INV-001 as PDF' }));
  expect(app.markInvoicePrinted).not.toHaveBeenCalled();
  expect(screen.getAllByText('Not Printed').length).toBeGreaterThan(0);
});

test('inventory export uses all products even when the list is filtered', async () => {
  await render(<InventoryScreen />);
  await fireEvent.changeText(screen.getByLabelText('Search inventory by product or supplier'), 'missing');
  await userEvent.press(screen.getByRole('button', { name:'Inventory Summary' }));
  expect(exportInventorySummary).toHaveBeenCalledWith(app.products);
});


test('print invoice uses selected paper and marks printed only after submission confirmation', async () => {
  await invoiceScreen();
  await userEvent.press(screen.getByRole('button', { name: /View details/ }));
  await userEvent.press(screen.getByRole('button', { name: 'Change invoice paper size' }));
  await userEvent.press(screen.getByRole('button', { name: 'Paper size: Large' }));
  await userEvent.press(screen.getByRole('button', { name: 'Print INV-001' }));
  expect(printInvoice).toHaveBeenCalledWith(expect.objectContaining({ id: 'invoice-1' }), app.products, 'large');
  expect(app.markInvoicePrinted).not.toHaveBeenCalled();
  expect(confirmAction).toHaveBeenCalledWith(expect.objectContaining({ title: 'Confirm printing', confirmLabel: 'Mark as Printed' }));
  await confirm();
  expect(app.markInvoicePrinted).toHaveBeenCalledWith('invoice-1');
  expect(screen.getAllByText('Printed', { exact: true }).length).toBeGreaterThan(1);
});

test('failed or cancelled print does not mark printed', async () => {
  printInvoice.mockRejectedValueOnce(new Error('Printer unavailable'));
  await invoiceScreen();
  await userEvent.press(screen.getByRole('button', { name: /View details/ }));
  await userEvent.press(screen.getByRole('button', { name: 'Print INV-001' }));
  expect(confirmAction).not.toHaveBeenCalled();
  expect(app.markInvoicePrinted).not.toHaveBeenCalled();
  await userEvent.press(screen.getByRole('button', { name: 'Print INV-001' }));
  expect(confirmAction).toHaveBeenCalled();
  // Cancelling does not invoke the confirmation callback.
  expect(app.markInvoicePrinted).not.toHaveBeenCalled();
  expect(screen.getAllByText('Not Printed').length).toBeGreaterThan(0);
});


test('nested screens share their page header and return through the existing stack', async () => {
  const goBack = jest.fn();
  for (const [Screen, title, backLabel] of [
    [CustomerProfilesScreen, 'View customers', 'Back to invoices'],
    [CustomerCreditsScreen, 'Customer credits', 'Back to balances'],
    [GCashTransactionsScreen, 'GCash transactions', 'Back to balances'],
    [BankTransferTransactionsScreen, 'Bank Transfer transactions', 'Back to balances'],
  ]) {
    const view = await render(<Screen navigation={{ ...navigation, goBack }} />);
    expect(screen.getByTestId('page-header')).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: title })).toBeOnTheScreen();
    await userEvent.press(screen.getByRole('button', { name: backLabel }));
    await view.unmount();
  }
  expect(goBack).toHaveBeenCalledTimes(4);
});

test('purchase form uses the shared page header and retains the discard confirmation', async () => {
  await render(<SupplierOrdersScreen navigation={navigation} />);
  await userEvent.press(screen.getByRole('button', { name: 'Create purchase', exact: true }));
  expect(screen.getByRole('header', { name: 'Purchase', exact: true })).toBeOnTheScreen();
  await userEvent.press(screen.getByRole('button', { name: 'Close create purchase', exact: true }));
  expect(screen.getByText('Discard this purchase?')).toBeOnTheScreen();
});
