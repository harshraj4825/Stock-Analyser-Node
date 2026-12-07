// Port of prediction/DividendPredictionService1 (and the scoring in service/DividendPredictor):
// scores each company's chance of going ex-dividend in a given month.
import { getDividends } from './nseDividendService.js';
import { config } from './config.js';
import { round } from './format.js';
import * as D from './dates.js';

const AMOUNT = /(?:Rs\.?|Re\.?)\s*([\d.]+)/i;

// ------------------------------------------------------------ public API

/** Companies likely to go ex-dividend in `ym`, highest score first. */
export async function predict(ym, minScore, limit) {
  const events = eventsFromRecords(await fetchDividends());
  return predictMonth(events, ym).filter((p) => p.score >= minScore).slice(0, limit);
}

/** Precision and recall of the predictions for a past month. */
export async function backtest(ym, threshold) {
  return backtestEvents(eventsFromRecords(await fetchDividends()), ym, threshold);
}

/** The last `historyYears` years of dividends, fetched from NSE on every call. */
async function fetchDividends() {
  const to = D.today();
  const from = D.addYears(to, -config.historyYears);
  return (await getDividends(D.formatDdMmYyyy(from), D.formatDdMmYyyy(to))) ?? [];
}

// ------------------------------------------------------------ records -> events

/** Turns NSE records into dated, de-duplicated dividend events sorted by ex-date. */
export function eventsFromRecords(records) {
  const seen = new Set();
  const events = [];
  for (const r of records ?? []) {
    const subject = r?.subject == null ? '' : String(r.subject);
    if (r?.symbol == null || r.symbol === '' || !subject.toLowerCase().includes('dividend')) continue;

    const exDate = D.parseDdMmmYyyy(r.exDate); // "-", null or malformed -> skipped
    if (!exDate) continue;

    const symbol = String(r.symbol);
    const key = `${symbol}|${D.toIsoDate(exDate)}|${subject}`;
    if (seen.has(key)) continue;
    seen.add(key);

    events.push({
      symbol,
      company: r.comp == null ? symbol : String(r.comp),
      exDate,
      amount: parseAmount(subject),
    });
  }
  return events.sort((a, b) => a.exDate - b.exDate);
}

function parseAmount(subject) {
  const m = AMOUNT.exec(subject);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isNaN(n) ? null : n;
}

// ------------------------------------------------------------ scoring

/** Scores every company. Only events before the month starts are used. */
export function predictMonth(events, ym) {
  const start = D.ymFirstDay(ym);
  const end = D.ymLastDay(ym);

  const bySymbol = new Map();
  for (const e of events) {
    if (!(e.exDate < start)) continue; // never look at the future
    if (!bySymbol.has(e.symbol)) bySymbol.set(e.symbol, []);
    bySymbol.get(e.symbol).push(e);
  }

  const out = [];
  for (const symbol of [...bySymbol.keys()].sort()) {
    const g = bySymbol.get(symbol);
    const dates = g.map((e) => e.exDate);

    const seas = seasonalScore(dates, ym, 2);
    const intv = intervalScore(dates, start, end);
    const nYears = Math.max(D.daysBetween(dates[0], dates.at(-1)) / 365, 1);
    const regular = Math.min(dates.length / (2 * nYears), 1);
    const score = 0.55 * seas + 0.30 * intv + 0.15 * regular * (seas > 0 || intv > 0 ? 1 : 0);

    // Expected amount: the last payment in the same calendar month, else the last payment.
    const amount = lastAmount(g.filter((e) => D.month(e.exDate) === ym.month)) ?? lastAmount(g);

    out.push({
      symbol,
      company: g.at(-1).company,
      score: round(score, 1000),
      seasonal: round(seas, 100),
      interval: round(intv, 100),
      historyCount: dates.length,
      lastExDate: D.toIsoDate(dates.at(-1)),
      expectedAmount: amount,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

export function backtestEvents(events, ym, threshold) {
  const flagged = new Set(predictMonth(events, ym)
    .filter((p) => p.score >= threshold)
    .map((p) => p.symbol));
  const actual = new Set(events
    .filter((e) => D.ymEquals(D.ymOf(e.exDate), ym))
    .map((e) => e.symbol));

  const truePositives = [...flagged].filter((s) => actual.has(s)).length;
  const precision = flagged.size === 0 ? 0 : truePositives / flagged.size;
  const recall = actual.size === 0 ? 0 : truePositives / actual.size;
  return {
    month: D.ymToString(ym),
    threshold,
    flagged: flagged.size,
    actual: actual.size,
    truePositives,
    precision: round(precision, 100),
    recall: round(recall, 100),
  };
}

function inWindow(dates, start, end, tolDays) {
  const lo = D.addDays(start, -tolDays);
  const hi = D.addDays(end, tolDays);
  return dates.some((d) => d >= lo && d <= hi);
}

/** Share of previous years in which the company paid around the same month. */
function seasonalScore(dates, target, yearsBack) {
  let hits = 0;
  for (let k = 1; k <= yearsBack; k++) {
    const past = D.ymMinusYears(target, k);
    if (inWindow(dates, D.ymFirstDay(past), D.ymLastDay(past), 10)) hits++;
  }
  return hits / yearsBack;
}

/** Projects the last payment forward by the median gap between payments. */
function intervalScore(dates, start, end) {
  if (dates.length < 2) return 0;
  const gaps = [];
  for (let i = 1; i < dates.length; i++) gaps.push(D.daysBetween(dates[i - 1], dates[i]));
  gaps.sort((a, b) => a - b);
  const n = gaps.length;
  const half = Math.floor(n / 2);
  const gap = n % 2 === 1 ? gaps[half] : (gaps[half - 1] + gaps[half]) / 2;
  if (gap < 20) return 0; // noise

  const last = dates.at(-1);
  const lower = D.addDays(start, -60);
  const upper = D.addDays(end, 60);
  let best = 0;
  for (let i = 1; i <= 7; i++) {
    const projected = D.addDays(last, Math.round(gap * i));
    if (projected < lower) continue;
    if (projected > upper) break;
    const distance = Math.max(0, D.daysBetween(projected, start), D.daysBetween(end, projected));
    best = Math.max(best, 1 - distance / 30);
  }
  return Math.max(best, 0);
}

function lastAmount(events) {
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].amount != null) return events[i].amount;
  }
  return null;
}