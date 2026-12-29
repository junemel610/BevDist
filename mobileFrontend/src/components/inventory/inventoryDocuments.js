import { fitLayout, onePagePdf, textWidth, wrapText } from '../documents/pdfLayout.js';
import { formatCaseQuantity } from '../orders/caseQuantity.js';
import { stockForCasePack } from './inventoryUtils.js';

// App-data already supplies all active products in their existing inventory order.
export function inventorySummaryRows(products) {
  return products.map(product => {
    const total = product.casePackIds?.length
      ? product.casePackIds.reduce((sum, id) => sum + Number(stockForCasePack(product, id).totalStock || 0), 0)
      : Number(product.totalStock || 0);
    return `${product.name} – ${formatCaseQuantity(total)}`;
  });
}
export function layoutInventorySummary(products, date) {
  const width = 612, height = 792, margin = 36, gap = 18;
  const rows = inventorySummaryRows(products);
  return fitLayout(size => {
    // Try fewer columns first at each font size to maintain reading order and readability.
    for (let columns = 1; columns <= 3; columns++) {
      const commands = [], lineHeight = size * 1.2;
      const text = (value, x, y, fontSize = size, bold = false, align = 'left') => ({ kind:'text', text:value, x, y, size:fontSize, bold, align });
      const titleSize = Math.max(14, size);
      commands.push(text('Inventory Summary', width / 2, margin + titleSize, titleSize, true, 'center'));
      commands.push(text(date, width / 2, margin + titleSize + lineHeight, size, false, 'center'));
      const start = margin + titleSize + lineHeight + 14;
      const columnWidth = (width - 2 * margin - (columns - 1) * gap) / columns;
      let column = 0, y = start;
      let valid = true;
      for (const row of rows) {
        const lines = wrapText(row, columnWidth, size);
        if (!lines) { valid = false; break; }
        if (y + lines.length * lineHeight > height - margin) { column++; y = start; }
        if (column >= columns || y + lines.length * lineHeight > height - margin) { valid = false; break; }
        const x = margin + column * (columnWidth + gap);
        if (lines.some(line => textWidth(line, size) > columnWidth + 1e-6)) { valid = false; break; }
        lines.forEach((line, i) => commands.push(text(line, x, y + size * .82 + i * lineHeight)));
        y += lines.length * lineHeight;
      }
      if (valid) return { width, height, commands, columns, rowCount: rows.length };
    }
    return null;
  }, { max: 12, min: 9 });
}
export function inventorySummaryPdf(products, date) {
  const layout = layoutInventorySummary(products, date);
  if (!layout) throw new Error('The inventory cannot fit readably on one Letter page. No products were omitted. Please review the summary requirement.');
  return onePagePdf(layout);
}
