import { Buffer } from 'buffer';
import { Platform } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import * as XLSX from '@redoper1/xlsx-js-style';
import { exportInvoicePdf, exportInvoiceExcel, printInvoice } from '../../src/components/orders/invoiceExport';
import { printWebDocument } from '../../src/components/documents/printWebDocument';
import { appFixture } from './fixtures';

jest.mock('expo-print', () => ({ printAsync: jest.fn() }));
jest.mock('../../src/components/documents/printWebDocument', () => ({ printWebDocument: jest.fn() }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({ documentDirectory: 'file:///documents/', cacheDirectory: 'file:///cache/', writeAsStringAsync: jest.fn() }));
jest.mock('@redoper1/xlsx-js-style', () => ({ ...jest.requireActual('@redoper1/xlsx-js-style'), writeFile: jest.fn() }));
let order, balance;
beforeEach(() => {
  ({ orders: [order], balances: [balance] } = appFixture());
  Sharing.isAvailableAsync.mockResolvedValue(true);
  Sharing.shareAsync.mockResolvedValue();
  FileSystem.writeAsStringAsync.mockResolvedValue();
});
afterEach(() => jest.restoreAllMocks());

test('native PDF saves a real one-page document with selected dimensions before sharing', async () => {
  await exportInvoicePdf(order, balance, [], 'medium');
  const [uri, encoded, options] = FileSystem.writeAsStringAsync.mock.calls[0];
  expect(uri).toBe('file:///documents/invoice-INV-001.pdf');
  const pdf = Buffer.from(encoded, 'base64').toString('ascii');
  expect(pdf).toMatch(/^%PDF-1.4/);
  expect(pdf).toContain('/MediaBox [0 0 306 270]');
  expect(pdf).toContain('/Count 1');
  expect(options).toEqual({ encoding: 'base64' });
  expect(Sharing.shareAsync).toHaveBeenCalledWith(uri, expect.objectContaining({ mimeType: 'application/pdf' }));
});

test('PDF reports overflow and sharing failures without claiming success', async () => {
  await expect(exportInvoicePdf({ ...order, items: Array(120).fill(order.items[0]) }, balance, [], 'small')).rejects.toThrow('cannot fit');
  expect(Sharing.shareAsync).not.toHaveBeenCalled();
  Sharing.isAvailableAsync.mockResolvedValueOnce(false);
  await expect(exportInvoicePdf(order, balance)).rejects.toThrow('sharing is unavailable');
  Sharing.shareAsync.mockRejectedValueOnce(new Error('Permission denied'));
  await expect(exportInvoicePdf(order, balance)).rejects.toThrow('Permission denied');
});

test('native Excel writes a real styled workbook and shares an XLSX file', async () => {
  await exportInvoiceExcel(order, balance);
  const [uri, encoded, options] = FileSystem.writeAsStringAsync.mock.calls[0];
  expect(uri).toBe('file:///cache/invoice-INV-001.xlsx');
  expect(options).toEqual({ encoding: 'base64' });
  const workbook = XLSX.read(encoded, { type: 'base64', cellStyles: true });
  expect(XLSX.utils.sheet_to_csv(workbook.Sheets.Invoice)).toContain('INV-001');
  expect(workbook.Sheets.Invoice['!merges'].length).toBeGreaterThan(0);
  expect(Sharing.shareAsync).toHaveBeenCalledWith(uri, expect.objectContaining({ mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
});

test('web Excel uses the browser download, not native file sharing', async () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  await exportInvoiceExcel(order, balance);
  expect(XLSX.writeFile).toHaveBeenCalledWith(expect.objectContaining({ Sheets: expect.any(Object) }), 'invoice-INV-001.xlsx', { bookType: 'xlsx' });
  expect(FileSystem.writeAsStringAsync).not.toHaveBeenCalled();
});

test('export filenames cannot escape the app document directory', async () => {
  await exportInvoicePdf({ ...order, invoiceNumber: '../../unsafe/invoice' }, balance);
  expect(FileSystem.writeAsStringAsync.mock.calls[0][0]).toBe('file:///documents/invoice-------unsafe-invoice.pdf');
});


test('native Print opens the system dialog using the same one-page PDF', async () => {
  await printInvoice(order, [], 'large');
  const uri = Print.printAsync.mock.calls[0][0].uri;
  expect(uri).toMatch(/^data:application\/pdf;base64,/);
  expect(Buffer.from(uri.split(',')[1], 'base64').toString('ascii')).toContain('/MediaBox [0 0 306 396]');
  expect(Sharing.shareAsync).not.toHaveBeenCalled();
});

test('web Print hands off a measured page, not the surrounding app UI', async () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  await printInvoice(order, [], 'medium');
  const html = printWebDocument.mock.calls[0][0];
  expect(html).toContain('@page { size: 306pt 270pt; margin: 0; }');
  expect(html).toContain('viewBox="0 0 306 270"');
  expect(html).toContain('Mila&#39;s Store');
  expect(html).not.toContain('Export PDF');
  expect(Print.printAsync).not.toHaveBeenCalled();
  await expect(printInvoice({ ...order, items: Array(120).fill(order.items[0]) }, [], 'small')).rejects.toThrow('cannot fit');
  expect(printWebDocument).toHaveBeenCalledTimes(1);
});
