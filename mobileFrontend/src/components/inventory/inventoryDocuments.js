import { fitLayout, onePagePdf, textWidth, wrapText } from '../documents/pdfLayout.js';
import { formatCaseQuantity } from '../orders/caseQuantity.js';
import { availableStock, totalAvailableStock } from './inventoryUtils.js';

// App-data supplies all active products in inventory order. Preserve that order
// within each supplier and organize the supplier sections alphabetically.
export function inventorySummaryGroups(products) {
  const groups = new Map();
  for (const product of products) {
    const supplier = String(product.supplier || '').trim() || 'Unassigned supplier';
    const key = product.supplierId ? `id:${product.supplierId}` : `name:${supplier}`;
    if (!groups.has(key)) groups.set(key, { supplier, rows: [], availableStock: 0 });
    const group = groups.get(key);
    const available = availableStock(product);
    group.availableStock += available;
    group.rows.push({ name: product.name, quantity: formatCaseQuantity(available, { groupThousands: true }) });
  }
  return [...groups.values()].sort((a, b) => a.supplier.localeCompare(b.supplier, 'en-PH'));
}

// Each column contains complete supplier tables where possible. If a single group
// cannot fit, carry its name and column headings forward along with the next rows.
function packTables(groups, columns, capacity, groupGap, allowSplit) {
  const result = [[]];
  let used = 0;
  const nextColumn = () => {
    if (result.length >= columns) return false;
    result.push([]);
    used = 0;
    return true;
  };
  for (const group of groups) {
    let first = 0;
    while (first < group.rows.length) {
      const heading = first ? group.continued : group.heading;
      const gap = used ? groupGap : 0;
      let height = heading.height;
      let end = first;
      while (end < group.rows.length) {
        // Keep the supplier subtotal with its last product, even in split tables.
        const rowHeight = group.rows[end].height + (end === group.rows.length - 1 ? group.subtotal.height : 0);
        if (used + gap + height + rowHeight > capacity + 1e-6) break;
        height += rowHeight;
        end++;
      }
      if (end === first || (!allowSplit && end !== group.rows.length)) {
        if (!used || !nextColumn()) return null;
        continue;
      }
      result.at(-1).push({ heading, rows: group.rows.slice(first, end), gap, subtotal: end === group.rows.length ? group.subtotal : null });
      used += gap + height;
      first = end;
      if (first < group.rows.length && !nextColumn()) return null;
    }
  }
  return result;
}

function balancedTables(groups, columns, capacity, groupGap, allowSplit) {
  let best = packTables(groups, columns, capacity, groupGap, allowSplit);
  if (!best || columns === 1) return best;
  // Find the smallest usable column height so short reports don't crowd one side.
  let low = 0, high = capacity;
  for (let i = 0; i < 16; i++) {
    const middle = (low + high) / 2;
    const candidate = packTables(groups, columns, middle, groupGap, allowSplit);
    if (candidate) { best = candidate; high = middle; }
    else low = middle;
  }
  return best;
}

export function layoutInventorySummary(products, date) {
  const width = 612, height = 792, margin = 36, gap = 18, groupGap = 10, inset = 4;
  const groups = inventorySummaryGroups(products);
  const totalLabel = `Total Available Stock: ${formatCaseQuantity(totalAvailableStock(products), { groupThousands: true })} cases`;
  const quantityLabel = 'Available Qty';
  return fitLayout(size => {
    const lineHeight = size * 1.18, rowPadding = 3;
    const titleSize = Math.max(14, size);
    const start = margin + titleSize + 2 * lineHeight + 14;
    const capacity = height - margin - start;
    const quantityWidth = Math.max(textWidth(quantityLabel, size, true), ...groups.flatMap(group => [
      textWidth(formatCaseQuantity(group.availableStock, { groupThousands: true }), size, true),
      ...group.rows.map(row => textWidth(row.quantity, size)),
    ]));
    const columnOptions = [1, 2, 3].map(columns => {
      const columnWidth = (width - 2 * margin - (columns - 1) * gap) / columns;
      const nameWidth = columnWidth - 2 * inset - quantityWidth - 10;
      if (nameWidth < size * 3) return null;
      const heading = label => {
        const lines = wrapText(label, nameWidth, size, true);
        return lines && { lines, height: lines.length * lineHeight + 3 };
      };
      const measured = groups.map(group => {
        const rows = group.rows.map(row => {
          const lines = wrapText(row.name, nameWidth, size);
          return lines && { ...row, lines, height: lines.length * lineHeight + rowPadding };
        });
        const subtotalLines = wrapText(`${group.supplier} Subtotal`, nameWidth, size, true);
        const subtotal = subtotalLines && {
          lines: subtotalLines,
          quantity: formatCaseQuantity(group.availableStock, { groupThousands: true }),
          height: subtotalLines.length * lineHeight + rowPadding + 2,
        };
        return { heading: heading(group.supplier), continued: heading(`${group.supplier} (cont.)`), rows, subtotal };
      });
      if (measured.some(group => !group.heading || !group.continued || !group.subtotal || group.rows.some(row => !row))) return null;
      return { columns, columnWidth, groups: measured };
    }).filter(Boolean);

    // Prefer whole supplier tables; only split a supplier if no whole-group
    // arrangement fits at this readable font size.
    for (const allowSplit of [false, true]) {
      for (const option of columnOptions) {
        const packed = balancedTables(option.groups, option.columns, capacity, groupGap, allowSplit);
        if (!packed) continue;
        const commands = [];
        const text = (value, x, y, fontSize = size, bold = false, align = 'left') => commands.push({ kind:'text', text:value, x, y, size:fontSize, bold, align });
        const rule = (x, x2, y) => commands.push({ kind:'line', x, x2, y });
        text('Inventory Summary', width / 2, margin + titleSize, titleSize, true, 'center');
        text(date, width / 2, margin + titleSize + lineHeight, size, false, 'center');
        text(totalLabel, width / 2, margin + titleSize + 2 * lineHeight, size, true, 'center');
        if (!groups.length) text('No products in inventory.', margin, start + size);
        packed.forEach((tables, column) => {
          const x = margin + column * (option.columnWidth + gap);
          const right = x + option.columnWidth;
          let y = start;
          for (const table of tables) {
            y += table.gap;
            table.heading.lines.forEach((line, i) => text(line, x + inset, y + size * .82 + i * lineHeight, size, true));
            text(quantityLabel, right - inset, y + size * .82, size, true, 'right');
            y += table.heading.height;
            rule(x, right, y);
            for (const row of table.rows) {
              const baseline = y + rowPadding / 2 + size * .82;
              row.lines.forEach((line, i) => text(line, x + inset, baseline + i * lineHeight));
              text(row.quantity, right - inset, baseline, size, false, 'right');
              y += row.height;
              rule(x, right, y);
            }
            if (table.subtotal) {
              const { lines, quantity, height: subtotalHeight } = table.subtotal;
              commands.push({ kind:'fillRect', x, y, width: option.columnWidth, height: subtotalHeight, gray: .92 });
              rule(x, right, y);
              const baseline = y + (rowPadding + 2) / 2 + size * .82;
              lines.forEach((line, i) => text(line, x + inset, baseline + i * lineHeight, size, true));
              text(quantity, right - inset, baseline, size, true, 'right');
              y += subtotalHeight;
              rule(x, right, y);
            }
          }
        });
        return { width, height, commands, columns: packed.length, rowCount: products.length };
      }
    }
    return null;
  }, { max: 12, min: 9 });
}
export function inventorySummaryPdf(products, date) {
  const layout = layoutInventorySummary(products, date);
  if (!layout) throw new Error('The inventory cannot fit readably on one Letter page. No products were omitted. Please review the summary requirement.');
  return onePagePdf(layout);
}
