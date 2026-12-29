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

test('inventory summary downloads one Letter-sized PDF with supplier and table headings', async ({ page, request }) => {
  const data = await business(request);
  await signIn(page);
  await page.getByRole('tab', { name: 'Inventory' }).click();
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Inventory Summary' }).click();
  const download = await waiting;
  const pdf = await fs.readFile(await download.path(), 'ascii');
  expect(pdf).toContain('/MediaBox [0 0 612 792]');
  expect(pdf).toContain('/Count 1');
  for (const text of [data.supplierName, data.product.name, 'Quantity']) expect(pdf).toContain(Buffer.from(text).toString('hex').toUpperCase());
  expect(pdf).not.toContain(`<${Buffer.from('Product').toString('hex').toUpperCase()}>`);
});


test('Print Invoice opens the isolated print document and confirmation controls saved printing status', async ({ page, request }) => {
  // Replace only the system print dialog, which cannot be automated in headless Chromium.
  await page.addInitScript(() => {
    if (window !== window.top) window.print = () => {
      window.top.__invoicePrintHtml = document.documentElement.outerHTML;
      window.dispatchEvent(new Event('afterprint'));
    };
  });
  const { data, order } = await preview(page, request);
  await page.getByRole('button', { name: 'Change invoice paper size' }).click();
  await page.getByRole('button', { name: 'Paper size: Large' }).click();
  const print = page.getByRole('button', { name: `Print ${order.invoiceNumber}`, exact: true });
  await print.click();
  const dialog = page.getByRole('alertdialog', { name: 'Confirm printing' });
  await expect(dialog).toBeVisible();
  // The portal's grey backdrop must fill the viewport, not just the dialog content.
  const assertFullBackdrop = async () => {
    const viewport = page.viewportSize();
    const backdrop = await dialog.locator('..').boundingBox();
    const box = await dialog.boundingBox();
    expect(backdrop.x).toBeCloseTo(0, 0);
    expect(backdrop.y).toBeCloseTo(0, 0);
    expect(backdrop.width).toBeCloseTo(viewport.width, 0);
    expect(backdrop.height).toBeCloseTo(viewport.height, 0);
    expect(box.x + box.width / 2).toBeCloseTo(viewport.width / 2, 0);
    expect(box.y + box.height / 2).toBeCloseTo(viewport.height / 2, 0);
  };
  const originalViewport = page.viewportSize();
  await assertFullBackdrop();
  await page.setViewportSize({ width: 390, height: 844 });
  await assertFullBackdrop();
  await page.setViewportSize(originalViewport);
  expect(await page.evaluate(() => window.__invoicePrintHtml)).toContain('@page { size: 306pt 396pt; margin: 0; }');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect((await data.snapshot()).orders.find(o => o.id === order.id).printed).toBe(false);
  await print.click();
  await dialog.getByRole('button', { name: 'Mark as Printed' }).click();
  await expect.poll(async () => (await data.snapshot()).orders.find(o => o.id === order.id).printed).toBe(true);
});
