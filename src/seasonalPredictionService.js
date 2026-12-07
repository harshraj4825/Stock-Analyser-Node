// Port of prediction/DividendPredictionService (the "gemini" predictor used by the UI):
// groups each company's dividends into seasonal slots and projects the next one.
import { getDividends } from './nseDividendService.js';
import { round } from './format.js';
import * as D from './dates.js';

// Finds the amount in subjects like "Interim Dividend - Rs 0.25 Per Share" or "Re. 1".
const AMOUNT_PATTERN = /(?:rs\.?|re\.?|inr)\s*(\d+(?:\.\d+)?)/i;

const CLUSTER_WINDOW_DAYS = 35; // +/- 35 days counts as the same seasonal slot
const EXCLUSION_WINDOW_DAYS = 45; // +/- 45 days means already paid or announced
const MAX_DAYS_SINCE_LAST_CYCLE = 410; // about 13.5 months: the company stopped paying

/**
 * Predicts companies likely to announce or go ex-dividend in the next `nextXDays` days.
 * With `useAnnouncementWindow`, the window is matched against the estimated announcement
 * date (ex-date minus 14 days for interim, 45 days for final) instead of the ex-date.
 */
export async function predictUpcomingDividends(lookbackYears, nextXDays, useAnnouncementWindow) {
  const today = D.today();
  // Fetch 60 days ahead so dividends NSE has already announced are seen and excluded.
  const records = await getDividends(
    D.formatDdMmYyyy(D.addYears(today, -lookbackYears)),
    D.formatDdMmYyyy(D.addDays(today, 60)),
  );
  return predictFromRecords(records, today, lookbackYears, nextXDays, useAnnouncementWindow);
}

/** The pure part of the predictor, separate from the NSE call so it can be tested. */
export function predictFromRecords(records, today, lookbackYears, nextXDays, useAnnouncementWindow) {
  const bySymbol = new Map();
  for (const record of records) {
    if (!isValidRegularDividend(record)) continue;
    const parsed = toParsedDividend(record);
    if (!parsed) continue;
    if (!bySymbol.has(parsed.symbol)) bySymbol.set(parsed.symbol, []);
    bySymbol.get(parsed.symbol).push(parsed);
  }

  const minOccurrences = Math.max(2, lookbackYears - 1);
  const targetEnd = D.addDays(today, nextXDays);
  const predictions = [];

  for (const events of bySymbol.values()) {
    const history = [...events].sort((a, b) => a.exDate - b.exDate);
    for (const cluster of clusterBySeason(history)) {
      const prediction = evaluateCluster(cluster, history, today, targetEnd, lookbackYears,
        minOccurrences, useAnnouncementWindow);
      if (prediction) predictions.push(prediction);
    }
  }

  // Earliest expected date first, then the most predictable timing.
  const key = useAnnouncementWindow ? 'expectedAnnounceDate' : 'expectedExDate';
  return predictions
    .sort((a, b) => a[key] - b[key] || a.spreadDaysStdDev - b.spreadDaysStdDev)
    .map(toOutput);
}

/** Keeps EQ-series dividends and drops special dividends that are not interim or final. */
function isValidRegularDividend(r) {
  if (!r || r.subject == null || r.exDate == null || r.exDate === '-') return false;
  if (r.series != null && r.series.trim().toUpperCase() !== 'EQ') return false;
  const subject = r.subject.toLowerCase();
  if (!subject.includes('dividend')) return false;
  const specialOnly = subject.includes('special') && !subject.includes('interim')
    && !subject.includes('final');
  return !specialOnly;
}

function toParsedDividend(r) {
  const exDate = D.parseDdMmmYyyy(r.exDate.trim(), { caseInsensitive: true });
  if (!exDate) return null;
  return {
    symbol: r.symbol,
    isin: r.isin,
    companyName: r.comp,
    exDate,
    dividendType: r.subject.toLowerCase().includes('final') ? 'FINAL' : 'INTERIM',
    amount: extractDividendAmount(r.subject),
  };
}

/** Groups dates into seasonal slots by day-of-year distance, wrapping across Dec/Jan. */
function clusterBySeason(sortedEvents) {
  const clusters = [];
  for (const event of sortedEvents) {
    let best = null;
    let minDistance = Infinity;
    for (const cluster of clusters) {
      const distance = circularDayDistance(event.exDate, cluster[0].exDate);
      if (distance <= CLUSTER_WINDOW_DAYS && distance < minDistance) {
        minDistance = distance;
        best = cluster;
      }
    }
    if (best) best.push(event);
    else clusters.push([event]);
  }
  return clusters;
}

function evaluateCluster(cluster, allEvents, today, targetEnd, lookbackYears, minOccurrences,
  useAnnouncementWindow) {
  const expectedExDate = projectNextSeasonalDate(cluster, today);

  // Skip it if the company already paid or announced a dividend near the projected date.
  const alreadyPaid = allEvents.some(
    (d) => Math.abs(D.daysBetween(d.exDate, expectedExDate)) <= EXCLUSION_WINDOW_DAYS);
  if (alreadyPaid) return null;

  // Count only history from before the exclusion window.
  const cutoff = D.addDays(expectedExDate, -EXCLUSION_WINDOW_DAYS);
  const historical = cluster.filter((d) => d.exDate < cutoff);
  const distinctYears = new Set(historical.map((d) => D.year(d.exDate))).size;
  if (distinctYears < minOccurrences) return null;

  const latest = historical.at(-1);
  if (D.daysBetween(latest.exDate, expectedExDate) > MAX_DAYS_SINCE_LAST_CYCLE) return null;

  const dividendType = dominantType(historical);
  const leadTimeDays = dividendType === 'FINAL' ? 45 : 14;
  const expectedAnnounceDate = D.addDays(expectedExDate, -leadTimeDays);

  const dateToMatch = useAnnouncementWindow ? expectedAnnounceDate : expectedExDate;
  if (dateToMatch < today || dateToMatch > targetEnd) return null;

  const stdDevDays = daySpreadStdDev(historical);
  const amounts = historical.map((d) => d.amount).filter((a) => a > 0);
  const avgAmount = amounts.length ? amounts.reduce((s, a) => s + a, 0) / amounts.length : 0;

  const confidence = distinctYears >= lookbackYears && stdDevDays <= 10 ? 'HIGH'
    : distinctYears >= minOccurrences && stdDevDays <= 20 ? 'MEDIUM'
      : 'LOW';

  return {
    symbol: latest.symbol,
    isin: latest.isin,
    companyName: latest.companyName,
    dividendType,
    expectedExDate,
    expectedAnnounceDate,
    lastDividendAmount: latest.amount,
    avgDividendAmount: round(avgAmount, 100),
    historicalOccurrences: distinctYears,
    lookbackYears,
    spreadDaysStdDev: round(stdDevDays, 10),
    confidence,
    previousExDates: historical.map((d) => d.exDate),
  };
}

/** Dates become ISO strings ("2026-12-04"), as Spring's Jackson wrote LocalDate. */
function toOutput(p) {
  return {
    ...p,
    expectedExDate: D.toIsoDate(p.expectedExDate),
    expectedAnnounceDate: D.toIsoDate(p.expectedAnnounceDate),
    previousExDates: p.previousExDates.map(D.toIsoDate),
  };
}

/** Moves the slot's average date into the coming cycle; more than 15 days past means next year. */
function projectNextSeasonalDate(cluster, today) {
  const anchor = cluster.at(-1).exDate;
  const avgOffset = cluster.reduce((s, d) => s + signedCircularOffset(anchor, d.exDate), 0)
    / cluster.length;
  const base = D.addDays(anchor, Math.round(avgOffset));

  let candidate = D.addYears(base, D.year(today) - D.year(base));
  if (candidate < D.addDays(today, -15)) candidate = D.addYears(candidate, 1);
  return candidate;
}

/** Day-of-year distance (0 to 182) between two dates, ignoring the year. */
function circularDayDistance(a, b) {
  const diff = Math.abs(D.dayOfYear(a) - D.dayOfYear(b));
  return Math.min(diff, 365 - diff);
}

/** Signed day-of-year offset (-182 to +182) from anchor to target. */
function signedCircularOffset(anchor, target) {
  let diff = D.dayOfYear(target) - D.dayOfYear(anchor);
  if (diff > 182) diff -= 365;
  if (diff < -182) diff += 365;
  return diff;
}

function daySpreadStdDev(cluster) {
  if (cluster.length <= 1) return 0;
  const anchor = cluster.at(-1).exDate;
  const offsets = cluster.map((d) => signedCircularOffset(anchor, d.exDate));
  const mean = offsets.reduce((s, x) => s + x, 0) / offsets.length;
  const variance = offsets.reduce((s, x) => s + (x - mean) ** 2, 0) / offsets.length;
  return Math.sqrt(variance);
}

function dominantType(cluster) {
  const finals = cluster.filter((d) => d.dividendType === 'FINAL').length;
  return finals * 2 >= cluster.length ? 'FINAL' : 'INTERIM';
}

function extractDividendAmount(subject) {
  const m = AMOUNT_PATTERN.exec(subject);
  return m ? Number(m[1]) : 0;
}