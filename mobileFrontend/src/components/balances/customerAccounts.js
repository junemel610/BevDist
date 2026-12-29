function customerKey(balance) {
  return balance.customerId
    ? `customer:${balance.customerId}`
    : `name:${String(balance.customerName || '').trim().toLocaleLowerCase()}`;
}

function invoiceDate(balance, ordersById) {
  return ordersById.get(balance.orderId)?.date || balance.dueDate || '';
}

function compareInvoiceAge(left, right, ordersById) {
  return invoiceDate(left, ordersById).localeCompare(invoiceDate(right, ordersById))
    || String(left.invoiceNumber).localeCompare(String(right.invoiceNumber));
}

export function groupOpenCustomerBalances(balances, orders = []) {
  const ordersById = new Map(orders.map(order => [order.id, order]));
  const accounts = new Map();
  balances.forEach(balance => {
    const remaining = Math.max(0, Number(balance.remainingBalance) || 0);
    if (balance.status === 'cancelled' || remaining <= 0) return;
    const key = customerKey(balance);
    const account = accounts.get(key) || {
      key,
      customerId: balance.customerId || null,
      id: balance.customerId || null,
      name: balance.customerName,
      customerName: balance.customerName,
      balances: [],
      outstanding: 0,
    };
    account.balances.push(balance);
    account.outstanding += remaining;
    accounts.set(key, account);
  });

  return [...accounts.values()]
    .map(account => ({
      ...account,
      balances: account.balances.slice().sort((a, b) => compareInvoiceAge(a, b, ordersById)),
    }))
    .sort((a, b) => a.customerName.localeCompare(b.customerName));
}

export function allocateAccountPayment(balances, orders, amount) {
  const payment = Number(amount);
  if (!Number.isFinite(payment) || payment <= 0) return { valid: false, applied: 0, excess: 0, allocations: [] };
  const ordersById = new Map(orders.map(order => [order.id, order]));
  const openBalances = balances
    .filter(balance => balance.status !== 'cancelled'
      && Number(balance.remainingBalance) > 0)
    .slice()
    .sort((a, b) => compareInvoiceAge(a, b, ordersById));
  const totalDue = openBalances.reduce((sum, balance) => sum + Math.round(Number(balance.remainingBalance) * 100), 0);
  if (!totalDue) return { valid: false, applied: 0, excess: 0, allocations: [] };

  const paymentCents = Math.round(payment * 100);
  let amountLeft = paymentCents;
  const allocations = [];
  for (const balance of openBalances) {
    if (amountLeft <= 0) break;
    const applied = Math.min(amountLeft, Math.round(Number(balance.remainingBalance) * 100));
    if (applied > 0) allocations.push({ balanceId: balance.id, invoiceNumber: balance.invoiceNumber, amount: applied / 100 });
    amountLeft -= applied;
  }
  const applied = Math.min(paymentCents, totalDue);
  return {
    valid: applied > 0,
    applied: applied / 100,
    excess: Math.max(0, paymentCents - totalDue) / 100,
    allocations,
  };
}

export function getSplitPaymentInput(amounts) {
  const methods = ['Cash', 'GCash', 'Bank Transfer'];
  const payments = [];
  let cents = 0;
  for (const method of methods) {
    const input = String(amounts[method] ?? '').trim();
    if (!input) continue;
    if (!/^\d+(\.\d{1,2})?$/.test(input) || Number(input) > 9999999999.99) {
      return { valid: false, total: 0, payments: [], error: 'Enter valid amounts with up to two decimal places.' };
    }
    const amountCents = Math.round(Number(input) * 100);
    if (amountCents > 0) {
      payments.push({ method, amountReceived: amountCents / 100 });
      cents += amountCents;
    }
  }
  const error = cents > 999999999999 ? 'Combined payment exceeds the maximum amount.'
    : payments.length < 2 ? 'Enter positive amounts for at least two payment methods.' : '';
  return { valid: !error, total: cents / 100, payments, error };
}
