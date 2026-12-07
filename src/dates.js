// Calendar-date helpers standing in for java.time.LocalDate / YearMonth.
// Dates are JS Date objects at UTC midnight, so day arithmetic never hits DST shifts.

const DAY_MS = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_INDEX = new Map(MONTHS.map((m, i) => [m.toLowerCase(), i + 1]));

const pad2 = (n) => String(n).padStart(2, '0');

export const date = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
export const year = (d) => d.getUTCFullYear();
export const month = (d) => d.getUTCMonth() + 1;
export const day = (d) => d.getUTCDate();
export const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Today's date on this machine (same as LocalDate.now()). */
export function today() {
  const now = new Date();
  return date(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export const addDays = (d, n) => new Date(d.getTime() + n * DAY_MS);

/** Like LocalDate.plusMonths: clamps the day to the end of a shorter month. */
export function addMonths(d, n) {
  const total = year(d) * 12 + (month(d) - 1) + n;
  const y = Math.floor(total / 12);
  const m = total - y * 12 + 1;
  return date(y, m, Math.min(day(d), daysInMonth(y, m)));
}

export const addYears = (d, n) => addMonths(d, 12 * n);
export const daysBetween = (from, to) => Math.round((to - from) / DAY_MS);
export const dayOfYear = (d) => daysBetween(date(year(d), 1, 1), d) + 1;

/** Parses NSE dates such as "03-Dec-2024". Returns null if the text is not a date. */
export function parseDdMmmYyyy(text, { caseInsensitive = false } = {}) {
  const m = /^(\d{2})-([A-Za-z]{3})-(\d{4})$/.exec(typeof text === 'string' ? text : '');
  if (!m) return null;
  if (!caseInsensitive && !MONTHS.includes(m[2])) return null;
  const mon = MONTH_INDEX.get(m[2].toLowerCase());
  if (!mon) return null;
  const y = Number(m[3]);
  const d = Number(m[1]);
  if (d < 1 || d > 31) return null;
  // java.time's default (SMART) resolver turns 31-Apr into 30-Apr; do the same.
  return date(y, mon, Math.min(d, daysInMonth(y, mon)));
}

export const formatDdMmYyyy = (d) => `${pad2(day(d))}-${pad2(month(d))}-${year(d)}`;
export const formatDdMmmYyyy = (d) => `${pad2(day(d))}-${MONTHS[month(d) - 1]}-${year(d)}`;
export const toIsoDate = (d) => d.toISOString().slice(0, 10);

export function fromIsoDate(text) {
  const [y, m, d] = text.split('-').map(Number);
  return date(y, m, d);
}

// ---------------------------------------------------------------- YearMonth

export function parseYearMonth(text) {
  const m = /^(\d{4})-(\d{2})$/.exec(text ?? '');
  if (!m) return null;
  const mon = Number(m[2]);
  return mon >= 1 && mon <= 12 ? { year: Number(m[1]), month: mon } : null;
}

export const ymOf = (d) => ({ year: year(d), month: month(d) });
export const ymFirstDay = (ym) => date(ym.year, ym.month, 1);
export const ymLastDay = (ym) => date(ym.year, ym.month, daysInMonth(ym.year, ym.month));
export const ymMinusYears = (ym, n) => ({ year: ym.year - n, month: ym.month });
export const ymEquals = (a, b) => a.year === b.year && a.month === b.month;
export const ymToString = (ym) => `${ym.year}-${pad2(ym.month)}`;
export const nextMonth = () => ymOf(addMonths(ymFirstDay(ymOf(today())), 1));