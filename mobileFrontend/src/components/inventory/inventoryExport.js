import { inventorySummaryPdf } from './inventoryDocuments';
import { exportPdfFile } from '../documents/pdfExport';
import { businessDate } from '../../utils/businessDate';

export async function exportInventorySummary(products) {
  const day = businessDate();
  const pdf = inventorySummaryPdf(products, day);
  await exportPdfFile(pdf, `inventory-summary-${day}.pdf`, 'Inventory Summary');
}
