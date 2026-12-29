import { Platform } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import * as XLSX from '@redoper1/xlsx-js-style';
import { invoiceWorkbook } from './invoiceDocuments';
import { invoiceSummary } from '../dashboard/salesSummary';
import { invoicePdf, layoutInvoice, recommendInvoicePaper } from './invoiceLayout';
import { base64Ascii, exportPdfFile } from '../documents/pdfExport';

import { onePagePrintHtml } from '../documents/pdfLayout';
import { printWebDocument } from '../documents/printWebDocument';

const safeInvoiceName = order => String(order.invoiceNumber || order.orderNumber || 'invoice').replace(/[^a-z0-9_-]/gi, '-');

export async function exportInvoicePdf(order, balance, products = [], paper = recommendInvoicePaper(order, products)) {
  const pdf = invoicePdf(order, paper, products);
  await exportPdfFile(pdf, `invoice-${safeInvoiceName(order)}.pdf`, `Invoice ${invoiceSummary(order, balance).invoiceNumber}`);
}

export async function exportInvoiceExcel(order, balance, products = []) {
  const invoice = invoiceSummary(order, balance);
  const workbook = invoiceWorkbook(order, invoice, products);
  const filename = `invoice-${safeInvoiceName(order)}.xlsx`;
  if (Platform.OS === 'web') {
    XLSX.writeFile(workbook, filename, { bookType: 'xlsx' });
    return;
  }

  const directory = FileSystem.cacheDirectory || FileSystem.documentDirectory;
  if (!directory) throw new Error('Device storage is unavailable.');
  const uri = `${directory}${filename}`;
  const base64 = XLSX.write(workbook, { bookType: 'xlsx', type: 'base64' });
  await FileSystem.writeAsStringAsync(uri, base64, { encoding: 'base64' });
  await Sharing.shareAsync(uri, {
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    UTI: 'org.openxmlformats.spreadsheetml.sheet',
    dialogTitle: `Invoice ${invoice.invoiceNumber}`,
  });
}

export async function printInvoice(order, products = [], paper = recommendInvoicePaper(order, products)) {
  if (Platform.OS !== 'web') {
    const pdf = invoicePdf(order, paper, products);
    await Print.printAsync({ uri: `data:application/pdf;base64,${base64Ascii(pdf)}` });
    return;
  }
  const layout = layoutInvoice(order, paper, products);
  if (!layout) throw new Error('The invoice cannot fit readably on this paper. Select a larger paper size.');
  await printWebDocument(onePagePrintHtml(layout));
}
