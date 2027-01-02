// PDF standard Helvetica/Helvetica-Bold metrics (WinAnsi). Arial-compatible widths.
const regular = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const bold = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
const specials = { '€':128, '‚':130, 'ƒ':131, '„':132, '…':133, '†':134, '‡':135, 'ˆ':136, '‰':137, 'Š':138, '‹':139, 'Œ':140, 'Ž':142, '‘':145, '’':146, '“':147, '”':148, '•':149, '–':150, '—':151, '˜':152, '™':153, 'š':154, '›':155, 'œ':156, 'ž':158, 'Ÿ':159 };
function charCode(char) {
  const code = char.codePointAt(0);
  if (code >= 32 && code <= 126 || code >= 160 && code <= 255) return code;
  if (specials[char]) return specials[char];
  throw new Error(`The PDF font cannot display “${char}”. Please review this product or customer name before exporting.`);
}
const textValue = value => String(value ?? '').replace(/\s+/g, ' ').trim();
export function textWidth(value, size, isBold = false) {
  const widths = isBold ? bold : regular;
  return [...textValue(value)].reduce((sum, char) => {
    const code = charCode(char);
    if (code <= 126) return sum + widths[code - 32];
    const base = char.normalize('NFD')[0];
    const ascii = base.charCodeAt(0);
    if (ascii >= 32 && ascii <= 126) return sum + widths[ascii - 32];
    return sum + (char === '–' ? 556 : 1000); // Conservative bound for other WinAnsi glyphs.
  }, 0) * size / 1000;
}
export function wrapText(value, width, size, isBold = false) {
  const text = textValue(value);
  if (!text) return [''];
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    const joined = line ? `${line} ${word}` : word;
    if (textWidth(joined, size, isBold) <= width) { line = joined; continue; }
    if (line) { lines.push(line); line = ''; }
    for (const char of word) {
      if (textWidth(line + char, size, isBold) > width) {
        if (!line) return null;
        lines.push(line); line = '';
      }
      if (textWidth(char, size, isBold) > width) return null;
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}
export function fitLayout(build, { max = 14.4, min = 8 } = {}) {
  for (let tenths = Math.round(max * 10); tenths >= Math.round(min * 10); tenths--) {
    const result = build(tenths / 10);
    if (result) return { ...result, fontSize: tenths / 10 };
  }
  return null;
}
const number = value => Number(value.toFixed(3));
const encode = value => [...textValue(value)].map(char => charCode(char).toString(16).padStart(2, '0')).join('').toUpperCase();
// All stream contents and offsets are ASCII: literal text is hex-encoded WinAnsi.
export function onePagePdf(layout) {
  const { width, height, commands } = layout;
  const stream = `1 g 0 0 ${width} ${height} re f\n` + commands.map(command => {
    if (command.kind === 'fillRect') return `q ${number(command.gray)} g ${number(command.x)} ${number(height - command.y - command.height)} ${number(command.width)} ${number(command.height)} re f Q`;
    if (command.kind === 'line') return `0 G 0.4 w ${number(command.x)} ${number(height - command.y)} m ${number(command.x2)} ${number(height - command.y)} l S`;
    const { text, size, bold: isBold, align, x, y } = command;
    const measured = textWidth(text, size, isBold);
    const left = x - (align === 'right' ? measured : align === 'center' ? measured / 2 : 0);
    return `BT /${isBold ? 'F2' : 'F1'} ${number(size)} Tf 0 g 1 0 0 1 ${number(left)} ${number(height - y)} Tm <${encode(text)}> Tj ET`;
  }).join('\n') + '\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((obj, index) => { offsets.push(pdf.length); pdf += `${index + 1} 0 obj\n${obj}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map(v => `${String(v).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return pdf;
}

// Print the same measured commands at their original point coordinates. The browser
// can print this isolated page without relying on its embedded PDF viewer.
const escapeXml = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
export function onePagePrintHtml({ width, height, commands }) {
  const content = commands.map(command => {
    if (command.kind === 'fillRect') return `<rect x="${number(command.x)}" y="${number(command.y)}" width="${number(command.width)}" height="${number(command.height)}" fill="rgb(${Math.round(command.gray * 255)},${Math.round(command.gray * 255)},${Math.round(command.gray * 255)})"/>`;
    if (command.kind === 'line') return `<line x1="${number(command.x)}" x2="${number(command.x2)}" y1="${number(command.y)}" y2="${number(command.y)}" stroke="black" stroke-width="0.4"/>`;
    const { text, size, bold: isBold, align, x, y } = command;
    const measured = textWidth(text, size, isBold);
    const left = x - (align === 'right' ? measured : align === 'center' ? measured / 2 : 0);
    if (!measured) return '';
    return `<text x="${number(left)}" y="${number(y)}" font-size="${number(size)}" font-weight="${isBold ? 'bold' : 'normal'}" textLength="${number(measured)}" lengthAdjust="spacingAndGlyphs">${escapeXml(textValue(text))}</text>`;
  }).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Invoice</title><style>@page { size: ${width}pt ${height}pt; margin: 0; } html, body { margin: 0; padding: 0; width: ${width}pt; height: ${height}pt; } svg { display: block; }</style></head><body><svg xmlns="http://www.w3.org/2000/svg" width="${width}pt" height="${height}pt" viewBox="0 0 ${width} ${height}" font-family="Arial, Helvetica, sans-serif" fill="black">${content}</svg></body></html>`;
}
