import { fitLayout, onePagePdf, textWidth, wrapText } from '../documents/pdfLayout.js';
import { INVOICE_BUSINESS } from './invoiceIdentity.js';
import { sortInvoiceProducts } from './distributorCatalog.js';
import { formatCaseQuantity } from './caseQuantity.js';
import { caseLineAmount, refundAmount } from './containerReturns.js';

export const INVOICE_PAPERS = {
  small: { label: 'Small', dimensions: '4.25 × 2.75 in', width: 306, height: 198 },
  medium: { label: 'Medium', dimensions: '4.25 × 3.75 in', width: 306, height: 270 },
  large: { label: 'Large', dimensions: '4.25 × 5.50 in', width: 306, height: 396 },
};
export const INVOICE_MARGINS = { left: 18, top: 18, right: 54, bottom: 54 };
const money = amount => Number(amount || 0).toLocaleString('en-PH', { maximumFractionDigits: 2, minimumFractionDigits: Number(amount || 0) % 1 ? 2 : 0 });
export function shortInvoiceNumber(value) {
  return String(value || '').replace(/^INV-(?:\d{8}|\d{6})-(\d+)$/, 'INV-$1');
}
const shortDate = value => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? String(value) : new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Manila', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date(value));
  const match = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[2]}/${match[3]}/${match[1].slice(2)}` : date;
};
export function invoicePrintRows(order, products = []) {
  const adjustments = order.containerReturns || [];
  const deposit = Number(order.containerDepositTotal ?? adjustments.filter(a => a.kind === 'deposit').reduce((sum, a) => sum + refundAmount(a), 0));
  const returned = Number(order.containerRefundTotal ?? adjustments.filter(a => a.kind !== 'deposit').reduce((sum, a) => sum + refundAmount(a), 0));
  const rows = sortInvoiceProducts(order.items || [], products).map(item => ({ label: item.productName, quantity: formatCaseQuantity(item.quantity), amount: money(caseLineAmount(item.quantity, item.casePrice ?? item.unitPrice)) }));
  const extra = [];
  if (deposit || returned) extra.push({ label: 'Deposit/Returns', amount: [deposit ? `+${money(deposit)}` : '', returned ? `-${money(returned)}` : ''].filter(Boolean).join(' / ') });
  if (Number(order.previousBalanceTotal)) extra.push({ label: 'Previous Balance', amount: `+${money(order.previousBalanceTotal)}` });
  return { rows, extra, total: money(order.grandTotal) };
}
export function layoutInvoice(order, paperKey, products = []) {
  const paper = INVOICE_PAPERS[paperKey];
  if (!paper) throw new Error('Select a valid invoice paper size.');
  const { width, height } = paper;
  const { left, top, right, bottom } = INVOICE_MARGINS;
  const inner = width - left - right, end = width - right;
  const content = invoicePrintRows(order, products);
  return fitLayout(size => {
    const commands = [], lineHeight = size * 1.1;
    let y = top;
    const row = (cells, isBold = false) => {
      const lines = cells.map(cell => cell.nowrap
        ? (textWidth(cell.text, size, isBold) <= cell.width ? [cell.text] : null)
        : wrapText(cell.text, cell.width, size, isBold));
      if (lines.some(value => !value)) return false;
      const count = Math.max(...lines.map(value => value.length));
      if (y + count * lineHeight > height - bottom + 0.00001) return false;
      cells.forEach((cell, index) => lines[index].forEach((text, i) => commands.push({ kind: 'text', text, x: cell.x, y: y + size * .82 + i * lineHeight, size, bold: isBold, align: cell.align })));
      y += count * lineHeight;
      return true;
    };
    const center = text => ({ text, x: left + inner / 2, width: inner, align: 'center' });
    const qtyWidth = Math.max(textWidth('Qty', size), ...content.rows.map(item => textWidth(item.quantity, size))) + 6;
    const priceWidth = Math.max(textWidth('Price', size), ...content.rows.map(item => textWidth(item.amount, size))) + 6;
    const nameWidth = inner - qtyWidth - priceWidth - 6;
    if (nameWidth < size * 3) return null;
    const columns = (label, quantity, amount) => [
      { text: label, x: left, width: nameWidth },
      { text: quantity, x: end - priceWidth - qtyWidth / 2, width: qtyWidth - 4, align: 'center', nowrap: true },
      { text: amount, x: end, width: priceWidth - 4, align: 'right', nowrap: true },
    ];
    if (!row([center(INVOICE_BUSINESS.name)], true) || !row([center('09569569553 / 856-70568')])) return null;
    if (!row([
      { text: shortInvoiceNumber(order.invoiceNumber || order.orderNumber), x: left, width: inner * .29 - 3 },
      { text: order.customer?.name || '', x: left + inner * .50, width: inner * .42 - 3, align: 'center' },
      { text: shortDate(order.date), x: end, width: inner * .29 - 3, align: 'right' },
    ])) return null;
    if (!row(columns('Product', 'Qty', 'Price'))) return null;
    commands.push({ kind:'line', x: left, x2: end, y });
    y += 1;
    for (const item of content.rows) if (!row(columns(item.label, item.quantity, item.amount))) return null;
    for (const [i, extra] of content.extra.entries()) {
      y += i ? 1.5 : 3;
      const amountWidth = textWidth(extra.amount, size) + 4;
      if (amountWidth >= inner - size * 3 || !row([{ text: extra.label, x: left, width: inner - amountWidth - 4 }, { text: extra.amount, x: end, width: amountWidth, align: 'right', nowrap: true }])) return null;
    }
    const totalWidth = textWidth(content.total, size, true) + 4;
    if (totalWidth >= inner - size * 3 || !row([{ text:'Total', x: end - totalWidth - 6, width: inner - totalWidth - 6, align:'right', nowrap:true }, { text:content.total, x:end, width:totalWidth, align:'right', nowrap:true }], true)) return null;
    return { width, height, commands, contentBottom: y };
  });
}
export function recommendInvoicePaper(order, products = []) {
  const count = order.items?.length || 0;
  const keys = Object.keys(INVOICE_PAPERS);
  const initial = count <= 6 ? 0 : count <= 10 ? 1 : 2;
  for (const key of keys.slice(initial)) {
    try { if (layoutInvoice(order, key, products)) return key; } catch { return keys[initial]; }
  }
  return 'large';
}
export function invoicePdf(order, paper, products = []) {
  const layout = layoutInvoice(order, paper, products);
  if (!layout) throw new Error('The invoice cannot fit readably on this paper. Select a larger paper size. No content was omitted.');
  return onePagePdf(layout);
}
