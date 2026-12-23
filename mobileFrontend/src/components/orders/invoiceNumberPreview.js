function manilaDateKey(date) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Manila',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(date);
  const month = parts.find(part => part.type === 'month')?.value;
  const year = parts.find(part => part.type === 'year')?.value;
  const day = parts.find(part => part.type === 'day')?.value;
  return `${year}${month}${day}`;
}

export function nextInvoiceNumber(orders, date = new Date()) {
  const dateKey = manilaDateKey(date);
  const prefix = `INV-${dateKey}-`;
  const highest = (orders || []).reduce((max, order) => {
    const number = String(order.invoiceNumber || '');
    if (!number.startsWith(prefix)) return max;
    const match = number.match(/^INV-\d{8}-(\d{4})$/);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `${prefix}${String(highest + 1).padStart(4, '0')}`;
}
