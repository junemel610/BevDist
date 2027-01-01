import { fitLayout, onePagePdf, textWidth, wrapText } from '../documents/pdfLayout.js';
import { INVOICE_BUSINESS } from './invoiceIdentity.js';
import { sortInvoiceProducts } from './distributorCatalog.js';
import { formatCaseQuantity } from './caseQuantity.js';
import { caseLineAmount, refundAmount } from './containerReturns.js';

export const INVOICE_PAPERS = {
  small: { label: 'Small', dimensions: '4.25 × 5.00 in', width: 306, height: 360 },
  medium: { label: 'Medium', dimensions: '4.25 × 5.50 in', width: 306, height: 396 },
  large: { label: 'Large', dimensions: '4.25 × 6.00 in', width: 306, height: 432, topMargin: 18 },
};
export const INVOICE_MARGINS = { left: 18, top: 9, right: 54, bottom: 54 };
const INVOICE_FONT_LIMITS = { max: 9.5, min: 8 };
const SECONDARY_FONT_RATIO = .75;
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
  const { left, right, bottom } = INVOICE_MARGINS;
  const top = paper.topMargin ?? INVOICE_MARGINS.top;
  const inner = width - left - right, end = width - right;
  const content = invoicePrintRows(order, products);
  const build = (size, preferSingleLine, allowWordBreak = false) => {
    const commands = [];
    const secondarySize = size * SECONDARY_FONT_RATIO;
    let y = top;
    // Measure each cell with its own font; align numerals with the primary row
    // baseline and reserve the full height of wrapped product/customer labels.
    const row = (cells, isBold = false) => {
      const rowSize = Math.max(...cells.map(cell => cell.size ?? size));
      const lineHeight = rowSize * 1.1;
      const lines = cells.map(cell => {
        const font = cell.size ?? size;
        if (preferSingleLine || cell.nowrap) {
          return textWidth(cell.text, font, isBold) <= cell.width ? [cell.text] : null;
        }
        if (!allowWordBreak && String(cell.text ?? '').split(/\s+/).some(word => textWidth(word, font, isBold) > cell.width)) return null;
        return wrapText(cell.text, cell.width, font, isBold);
      });
      if (lines.some(value => !value)) return false;
      const count = Math.max(...lines.map(value => value.length));
      if (y + count * lineHeight > height - bottom + 0.00001) return false;
      cells.forEach((cell, index) => lines[index].forEach((text, i) => commands.push({
        kind: 'text', text, x: cell.x, y: y + rowSize * .82 + i * lineHeight,
        size: cell.size ?? size, bold: isBold, align: cell.align,
      })));
      y += count * lineHeight;
      return true;
    };
    const center = (text, font = size, nowrap = false) => ({ text, x: left + inner / 2, width: inner, align: 'center', size: font, nowrap });
    const gap = size * .18;
    const qtyWidth = Math.max(inner * .15, textWidth('Qty', secondarySize) + 6,
      ...content.rows.map(item => textWidth(item.quantity, secondarySize) + 6));
    const priceWidth = Math.max(inner * .25, textWidth('Price', secondarySize) + 6,
      ...content.rows.map(item => textWidth(item.amount, secondarySize) + 6));
    const nameWidth = inner - qtyWidth - priceWidth - 3;
    if (nameWidth < size * 3) return null;
    const columns = (label, quantity, amount) => [
      { text: label, x: left, width: nameWidth },
      { text: quantity, x: end - priceWidth - qtyWidth / 2, width: qtyWidth - 4, size: secondarySize, align: 'center', nowrap: true },
      { text: amount, x: end, width: priceWidth - 4, size: secondarySize, align: 'right', nowrap: true },
    ];
    if (!row([center(INVOICE_BUSINESS.name, secondarySize, true)], true)
      || !row([center('09569569553 / 856-70568', secondarySize, true)])) return null;
    y += gap;
    const date = shortDate(order.date);
    const dateWidth = textWidth(date, secondarySize);
    if (!row([
      { text: shortInvoiceNumber(order.invoiceNumber || order.orderNumber), x: left, width: inner - dateWidth - 6, size: secondarySize, nowrap: true },
      { text: date, x: end, width: dateWidth + 1e-6, size: secondarySize, align: 'right', nowrap: true },
    ])) return null;
    y += gap;
    if (!row([center(order.customer?.name || '')], true)) return null;
    y += gap;
    if (!row(columns('Product', 'Qty', 'Price'))) return null;
    commands.push({ kind: 'line', x: left, x2: end, y });
    y += 1;
    for (const item of content.rows) if (!row(columns(item.label, item.quantity, item.amount))) return null;
    for (const [i, extra] of content.extra.entries()) {
      y += i ? gap : gap * 2;
      const amountWidth = textWidth(extra.amount, secondarySize) + 4;
      if (amountWidth >= inner - size * 3 || !row([
        { text: extra.label, x: left, width: inner - amountWidth - 4, nowrap: true },
        { text: extra.amount, x: end, width: amountWidth, size: secondarySize, align: 'right', nowrap: true },
      ])) return null;
    }
    const totalWidth = textWidth(content.total, size, true) + 4;
    const labelWidth = textWidth('Total', size, true);
    const totalGap = 6;
    if (totalWidth + labelWidth + totalGap > inner) return null;
    y += gap * 2;
    commands.push({ kind: 'line', x: end - Math.max(inner * .34, totalWidth + labelWidth + totalGap), x2: end, y });
    y += 1;
    if (!row([
      { text: 'Total', x: end - totalWidth - totalGap, width: inner - totalWidth - totalGap, align: 'right', nowrap: true },
      { text: content.total, x: end, width: totalWidth, align: 'right', nowrap: true },
    ], true)) return null;
    return { width, height, commands, contentBottom: y, secondaryFontSize: secondarySize };
  };
  // Fit by width as well as height: use the largest font that keeps every
  // row on one line. Wrap unusually long labels only when no single-line
  // layout fits at the established minimum font size.
  return fitLayout(size => build(size, true), INVOICE_FONT_LIMITS)
    ?? fitLayout(size => build(size, false), INVOICE_FONT_LIMITS)
    ?? fitLayout(size => build(size, false, true), INVOICE_FONT_LIMITS);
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
