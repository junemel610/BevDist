import { Platform } from 'react-native';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import * as XLSX from '@redoper1/xlsx-js-style';
import { invoiceWorkbook } from './invoiceDocuments';
import { invoiceSummary } from '../dashboard/salesSummary';
import { invoicePdf, recommendInvoicePaper } from './invoiceLayout';
import { exportPdfFile } from '../documents/pdfExport';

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
