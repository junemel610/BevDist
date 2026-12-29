const cents = amount => Math.round(Number(amount) * 100);

// A receipt is counted once, regardless of the number of invoices it pays.
// The compatibility ledger supplies historical labels only, not money totals.
export function paymentMethodHistory(payments, paymentTransactions, customers, orders, method) {
  const ledger = new Map(paymentTransactions.map(row => [row.id, row]));
  const invoiceById = new Map(orders.map(order => [order.id, order]));
  const customerNames = new Map(customers.map(customer => [customer.id, customer.name]));
  for (const order of orders) {
    if (order.customerId && order.customer?.name && !customerNames.has(order.customerId)) customerNames.set(order.customerId, order.customer.name);
  }
  const totals = { received: 0, applied: 0, excess: 0 };
  const transactions = [];
  for (const receipt of payments) {
    if (receipt.method !== method) continue;
    const allocations = receipt.allocations || [];
    const received = cents(receipt.amountReceived);
    const applied = allocations.reduce((sum, allocation) => sum + cents(allocation.amountApplied), 0);
    const excess = received - applied;
    totals.received += received;
    totals.applied += applied;
    totals.excess += excess;
    const common = { receiptId: receipt.id, customerId: receipt.customerId, method, date: receipt.date };
    const customerName = customerNames.get(receipt.customerId) || 'Customer profile unavailable';
    if (!allocations.length) {
      transactions.push({ ...common, id: `${receipt.id}:unallocated`, customerName, invoiceNumber: null, amountReceived: received / 100, amountApplied: 0, excess: excess / 100, unallocated: true });
      continue;
    }
    allocations.forEach((allocation, index) => {
      const id = `${receipt.id}:${allocation.invoiceId}`;
      const historical = ledger.get(id);
      const invoice = invoiceById.get(allocation.invoiceId);
      const allocated = cents(allocation.amountApplied);
      const remainder = index === allocations.length - 1 ? excess : 0;
      transactions.push({
        ...common, id, orderId: allocation.invoiceId,
        customerName: historical?.customerName || invoice?.customer?.name || customerName,
        invoiceNumber: historical?.invoiceNumber || invoice?.invoiceNumber || 'Invoice unavailable',
        amountReceived: (allocated + remainder) / 100, amountApplied: allocated / 100, excess: remainder / 100,
      });
    });
  }
  return {
    totals: { received: totals.received / 100, applied: totals.applied / 100, excess: totals.excess / 100 },
    transactions: transactions.sort((a, b) => b.date.localeCompare(a.date)),
  };
}
