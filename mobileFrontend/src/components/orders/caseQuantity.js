export function formatCaseQuantity(value, { groupThousands = false } = {}) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return String(value ?? '0');
  const sign = amount < 0 ? '-' : '';
  const absolute = Math.abs(amount);
  const whole = Math.floor(absolute);
  const fraction = absolute - whole;
  const wholeText = groupThousands ? whole.toLocaleString('en-PH') : String(whole);
  if (Math.abs(fraction - 0.5) < 0.000001) return `${sign}${whole ? `${wholeText} ` : ''}1/2`;
  if (fraction < 0.000001) return `${sign}${wholeText}`;
  return `${sign}${absolute.toLocaleString('en-PH', { maximumFractionDigits: 3 })}`;
}
