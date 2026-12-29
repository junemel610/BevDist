import { sortInvoiceProducts } from './distributorCatalog.js';
import * as XLSX from '@redoper1/xlsx-js-style';
import { refundAmount, caseLineAmount } from './containerReturns.js';
import { casePackDisplay } from './casePacks.js';
import { formatCaseQuantity } from './caseQuantity.js';
import { INVOICE_BUSINESS, formatInvoiceDate } from './invoiceIdentity.js';

const peso = amount => Number(amount ?? 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const quantity = amount => formatCaseQuantity(amount);

export function invoiceWorkbook(order, invoice, products = []) {
  const ink = 'FF111111';
  const border = 'FF999999';
  const returnEntries = order.containerReturns || [];
  const productSubtotal = Number(order.subtotal ?? order.items.reduce((sum, item) => sum + caseLineAmount(item.quantity, Number(item.casePrice ?? item.unitPrice) || 0), 0));
  const depositTotal = Number(order.containerDepositTotal ?? returnEntries.filter(entry => entry.kind === 'deposit').reduce((sum, entry) => sum + refundAmount(entry), 0));
  const returnTotal = Number(order.containerRefundTotal ?? returnEntries.filter(entry => entry.kind !== 'deposit').reduce((sum, entry) => sum + refundAmount(entry), 0));
  const rows = [
    [INVOICE_BUSINESS.name],
    [INVOICE_BUSINESS.street],
    [INVOICE_BUSINESS.city],
    [INVOICE_BUSINESS.contact],
    [],
    ['INV:', invoice.invoiceNumber, 'Date:', formatInvoiceDate(order.date)],
    [],
    ['Customer details'],
    ['Address:', order.customer.name || ''],
    ['Name:', order.customer.address || ''],
    ['Contact / Tel No:', order.customer.contact || ''],
    [],
    ['Product', null, 'QTY', 'PRICE'],
    ...sortInvoiceProducts(order.items, products).map(item => {
      const price = Number(item.casePrice ?? item.unitPrice) || 0;
      return [
        `${item.productName}\n${item.unitsPerCase ? casePackDisplay({ id: item.packId, label: item.packLabel, unitsPerCase: item.unitsPerCase }) : item.packLabel || 'Case'} · ₱${peso(price)} per case`,
        null,
        quantity(item.quantity),
        caseLineAmount(item.quantity || 0, price),
      ];
    }),
  ];
  const itemStart = 13;
  const itemEnd = itemStart + order.items.length - 1;
  let adjustmentHeadingRow = null;
  let adjustmentStart = null;
  if (returnEntries.length) {
    adjustmentHeadingRow = rows.length;
    rows.push(['Deposit / Return']);
    adjustmentStart = rows.length;
    rows.push(...returnEntries.map(entry => [
      `${entry.kind === 'deposit' ? 'Deposit' : 'Return'}: ${entry.type}\n₱${peso(entry.amountPerCase ?? entry.refundPerCase)} per case`,
      null,
      quantity(entry.quantity),
      (entry.kind === 'deposit' ? 1 : -1) * refundAmount(entry),
    ]));
  }
  rows.push([]);
  const summaryStart = rows.length;
  rows.push(
    ['Product subtotal', null, null, productSubtotal],
    ['Deposits added', null, null, depositTotal],
    ['Returns deducted', null, null, -returnTotal],
    ['GRAND TOTAL', null, null, Number(order.grandTotal) || 0],
    ['Payments and credit applied', null, null, -Number(invoice.amountPaid || 0)],
    ['Remaining balance', null, null, Number(invoice.remainingBalance || 0)],
    ['Payment status', null, null, invoice.status],
  );
  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  worksheet['!cols'] = [{ wch: 30 }, { wch: 18 }, { wch: 12 }, { wch: 20 }];
  worksheet['!rows'] = rows.map((_, row) => ({ hpt: row === 0 ? 28 : row === 1 || row === 2 || row === 3 ? 20 : row === 12 ? 24 : (row >= itemStart && row <= itemEnd) || (adjustmentStart !== null && row >= adjustmentStart && row < adjustmentStart + returnEntries.length) ? 36 : 21 }));
  worksheet['!merges'] = [
    ...[0, 1, 2, 3, 7].map(row => ({ s: { r: row, c: 0 }, e: { r: row, c: 3 } })),
    { s: { r: 8, c: 1 }, e: { r: 8, c: 3 } },
    { s: { r: 9, c: 1 }, e: { r: 9, c: 3 } },
    { s: { r: 10, c: 1 }, e: { r: 10, c: 3 } },
    { s: { r: 12, c: 0 }, e: { r: 12, c: 1 } },
    ...Array.from({ length: order.items.length }, (_, index) => ({ s: { r: itemStart + index, c: 0 }, e: { r: itemStart + index, c: 1 } })),
    ...(adjustmentHeadingRow === null ? [] : [{ s: { r: adjustmentHeadingRow, c: 0 }, e: { r: adjustmentHeadingRow, c: 3 } }]),
    ...Array.from({ length: 7 }, (_, index) => ({ s: { r: summaryStart + index, c: 0 }, e: { r: summaryStart + index, c: 2 } })),
  ];

  const styleRange = (startRow, endRow, startCol, endCol, style) => {
    for (let row = startRow; row <= endRow; row += 1) {
      for (let col = startCol; col <= endCol; col += 1) {
        const address = XLSX.utils.encode_cell({ r: row, c: col });
        worksheet[address] ||= { t: 's', v: '' };
        worksheet[address].s = style;
      }
    }
  };
  const bodyStyle = { font: { name: 'Arial', color: { rgb: ink }, sz: 10 }, alignment: { vertical: 'center', wrapText: true } };
  const lineStyle = { ...bodyStyle, border: { bottom: { style: 'thin', color: { rgb: border } } } };
  styleRange(0, 0, 0, 3, { ...bodyStyle, font: { ...bodyStyle.font, bold: true, sz: 16 }, alignment: { horizontal: 'center', vertical: 'center' } });
  styleRange(1, 3, 0, 3, { ...bodyStyle, alignment: { horizontal: 'center', vertical: 'center' } });
  styleRange(5, 5, 0, 3, { ...bodyStyle, font: { ...bodyStyle.font, bold: true } });
  styleRange(7, 7, 0, 3, { ...bodyStyle, font: { ...bodyStyle.font, bold: true }, border: { bottom: { style: 'thin', color: { rgb: ink } } } });
  styleRange(8, 10, 0, 0, { ...bodyStyle, font: { ...bodyStyle.font, bold: true } });
  styleRange(8, 10, 1, 3, bodyStyle);
  styleRange(12, 12, 0, 3, { ...bodyStyle, font: { ...bodyStyle.font, bold: true }, border: { bottom: { style: 'medium', color: { rgb: ink } } } });
  if (order.items.length) {
    styleRange(itemStart, itemEnd, 0, 1, lineStyle);
    styleRange(itemStart, itemEnd, 2, 2, { ...lineStyle, alignment: { horizontal: 'center', vertical: 'center' } });
    styleRange(itemStart, itemEnd, 3, 3, { ...lineStyle, alignment: { horizontal: 'right', vertical: 'center' }, numFmt: '₱#,##0.00' });
  }
  if (adjustmentHeadingRow !== null) {
    styleRange(adjustmentHeadingRow, adjustmentHeadingRow, 0, 3, { ...bodyStyle, font: { ...bodyStyle.font, bold: true }, border: { bottom: { style: 'thin', color: { rgb: ink } } } });
    styleRange(adjustmentStart, adjustmentStart + returnEntries.length - 1, 0, 1, lineStyle);
    styleRange(adjustmentStart, adjustmentStart + returnEntries.length - 1, 2, 2, { ...lineStyle, alignment: { horizontal: 'center', vertical: 'center' } });
    styleRange(adjustmentStart, adjustmentStart + returnEntries.length - 1, 3, 3, { ...lineStyle, alignment: { horizontal: 'right', vertical: 'center' }, numFmt: '₱#,##0.00;[Red](₱#,##0.00)' });
  }
  styleRange(summaryStart, summaryStart + 5, 0, 2, { ...bodyStyle, font: { ...bodyStyle.font, bold: true } });
  styleRange(summaryStart, summaryStart + 5, 3, 3, { ...bodyStyle, alignment: { horizontal: 'right', vertical: 'center' }, numFmt: '₱#,##0.00;[Red](₱#,##0.00)' });
  styleRange(summaryStart + 3, summaryStart + 3, 0, 3, { ...bodyStyle, font: { ...bodyStyle.font, bold: true, sz: 12 }, border: { top: { style: 'thin', color: { rgb: ink } }, bottom: { style: 'double', color: { rgb: ink } } } });
  styleRange(summaryStart + 6, summaryStart + 6, 0, 2, { ...bodyStyle, font: { ...bodyStyle.font, bold: true } });
  styleRange(summaryStart + 6, summaryStart + 6, 3, 3, bodyStyle);
  workbook.Props = { Title: `Invoice ${invoice.invoiceNumber}`, Subject: `Invoice for ${order.customer.name}`, Author: "Mila's Store" };
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Invoice');
  return workbook;
}
