const { test, expect } = require('@playwright/test');
const XLSX = require('@redoper1/xlsx-js-style');
const fs = require('node:fs/promises');
const { Buffer } = require('node:buffer');
const { business, signIn, preparePage, openInvoice } = require('./helpers.cjs');
test.beforeEach(preparePage);
async function preview(page, request) {
  const data = await business(request), invoice = await data.invoice(1.5, { containerReturns: [{ type: 'Empty A', quantity: 0.5, refundPerCase: 20 }] });
  await signIn(page); const order = await openInvoice(page, data, invoice.id);
  return { data, order };
}

test('Excel action downloads a styled workbook with the selected customer, case quantity and refund', async ({ page, request }) => {
  const { data, order } = await preview(page, request);
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: `Export ${order.invoiceNumber} as Excel` }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toBe(`invoice-${order.invoiceNumber}.xlsx`);
  const workbook = XLSX.readFile(await download.path(), { cellStyles: true }), sheet = workbook.Sheets[workbook.SheetNames[0]];
  const csv = XLSX.utils.sheet_to_csv(sheet);
  for (const text of [data.customer.name, data.product.name, order.invoiceNumber, 'Empty A', '140', '1 1/2']) expect(csv).toContain(text);
  expect(sheet['!merges'].length).toBeGreaterThan(0);
  await expect.poll(async () => (await data.snapshot()).orders.find(o => o.id === order.id).printed).toBe(true);
});

test('PDF downloads a single invoice page with the selected dimensions, then persists printing status', async ({ page, request }, testInfo) => {
  const { data, order } = await preview(page, request);
  await page.getByRole('button', { name: 'Change invoice paper size' }).click();
  await page.getByRole('button', { name: 'Paper size: Medium' }).click();
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: `Export ${order.invoiceNumber} as PDF` }).click();
  const download = await waiting;
  const pdf = await fs.readFile(await download.path(), 'ascii');
  expect(pdf).toContain('%PDF-1.4');
  expect(pdf).toContain('/MediaBox [0 0 306 270]');
  expect(pdf).toContain('/Count 1');
  expect(pdf).toContain(Buffer.from("Mila's Store").toString('hex').toUpperCase());
  await expect.poll(async () => (await data.snapshot()).orders.find(o => o.id === order.id).printed).toBe(true);
  await testInfo.attach('Invoice PDF', { body: Buffer.from(pdf), contentType: 'application/pdf' });
});

test('inventory summary downloads one Letter-sized PDF', async ({ page, request }) => {
  await business(request);
  await signIn(page);
  await page.getByRole('tab', { name: 'Inventory' }).click();
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Inventory Summary' }).click();
  const download = await waiting;
  const pdf = await fs.readFile(await download.path(), 'ascii');
  expect(pdf).toContain('/MediaBox [0 0 612 792]');
  expect(pdf).toContain('/Count 1');
});
