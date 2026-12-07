/** Prints a number the way Java's Double.toString does for normal values: 10 -> "10.0", 2.4 -> "2.4". */
export const javaDouble = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

export const round = (value, factor) => Math.round(value * factor) / factor;

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}