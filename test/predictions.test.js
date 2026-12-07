import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../src/dates.js';
import { predictFromRecords } from '../src/seasonalPredictionService.js';
import { eventsFromRecords, predictMonth, backtestEvents } from '../src/scorePredictionService.js';

const record = (symbol, exDate, subject, series = 'EQ') =>
  ({ symbol, comp: `${symbol} Ltd`, isin: `IN${symbol}`, exDate, subject, series });

// ABC pays an interim dividend in early January every year.
const ABC = [
  record('ABC', '05-Jan-2024', 'Interim Dividend - Rs 2 Per Share'),
  record('ABC', '08-Jan-2025', 'Interim Dividend - Rs 2.5 Per Share'),
  record('ABC', '06-Jan-2026', 'Interim Dividend - Rs 3 Per Share'),
];
const IGNORED = [
  record('SPC', '05-Jan-2025', 'Special Dividend - Rs 10'), // special only
  record('SPC', '05-Jan-2026', 'Special Dividend - Rs 10'),
  record('BEE', '05-Jan-2025', 'Interim Dividend - Rs 1', 'BE'), // not EQ
  record('BEE', '05-Jan-2026', 'Interim Dividend - Rs 1', 'BE'),
  record('BAD', '-', 'Interim Dividend - Rs 1'), // no ex-date
];
// XYZ also pays in January, but has already announced this cycle's dividend.
const XYZ = [
  record('XYZ', '10-Jan-2024', 'Interim Dividend - Rs 1'),
  record('XYZ', '10-Jan-2025', 'Interim Dividend - Rs 1'),
  record('XYZ', '10-Jan-2026', 'Interim Dividend - Rs 1'),
  record('XYZ', '09-Jan-2027', 'Interim Dividend - Rs 1'),
];
const RECORDS = [...ABC, ...IGNORED, ...XYZ];

test('date helpers behave like java.time', () => {
  assert.equal(D.toIsoDate(D.addYears(D.date(2024, 2, 29), 1)), '2025-02-28');
  assert.equal(D.toIsoDate(D.addMonths(D.date(2026, 1, 31), 1)), '2026-02-28');
  assert.equal(D.toIsoDate(D.parseDdMmmYyyy('31-Apr-2025')), '2025-04-30');
  assert.equal(D.parseDdMmmYyyy('03-dec-2024'), null);
  assert.equal(D.toIsoDate(D.parseDdMmmYyyy('03-dec-2024', { caseInsensitive: true })), '2024-12-03');
  assert.equal(D.parseDdMmmYyyy('-'), null);
  assert.equal(D.formatDdMmYyyy(D.date(2026, 3, 9)), '09-03-2026');
  assert.equal(D.dayOfYear(D.date(2024, 12, 31)), 366);
  assert.deepEqual(D.parseYearMonth('2026-13'), null);
});

test('seasonal predictor projects the January slot', () => {
  const today = D.date(2026, 12, 20);
  const result = predictFromRecords(RECORDS, today, 3, 30, false);
  assert.deepEqual(result, [{
    symbol: 'ABC',
    isin: 'INABC',
    companyName: 'ABC Ltd',
    dividendType: 'INTERIM',
    expectedExDate: '2027-01-06',
    expectedAnnounceDate: '2026-12-23',
    lastDividendAmount: 3,
    avgDividendAmount: 2.5,
    historicalOccurrences: 3,
    lookbackYears: 3,
    spreadDaysStdDev: 1.2,
    confidence: 'HIGH',
    previousExDates: ['2024-01-05', '2025-01-08', '2026-01-06'],
  }]);
});

test('seasonal predictor respects the window', () => {
  const today = D.date(2026, 12, 20);
  assert.equal(predictFromRecords(RECORDS, today, 3, 10, false).length, 0); // ex-date is 17 days out
  assert.equal(predictFromRecords(RECORDS, today, 3, 10, true).length, 1); // announcement is 3 days out
});

test('score predictor ranks ABC for January 2027', () => {
  const events = eventsFromRecords([...ABC, ...ABC]); // duplicates are dropped
  assert.equal(events.length, 3);
  assert.deepEqual(predictMonth(events, { year: 2027, month: 1 }), [{
    symbol: 'ABC',
    company: 'ABC Ltd',
    score: 0.962,
    seasonal: 1,
    interval: 1,
    historyCount: 3,
    lastExDate: '2026-01-06',
    expectedAmount: 3,
  }]);
});

test('backtest counts hits in a past month', () => {
  // Like the Java version, the score predictor keeps special and non-EQ dividends,
  // so SPC and BEE count as actual January payers but score below the threshold.
  const events = eventsFromRecords(RECORDS);
  assert.deepEqual(backtestEvents(events, { year: 2026, month: 1 }, 0.5), {
    month: '2026-01', threshold: 0.5, flagged: 2, actual: 4, truePositives: 2, precision: 1, recall: 0.5,
  });
});