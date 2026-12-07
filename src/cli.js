#!/usr/bin/env node
// Port of service/DividendPredictor's main method: predictions from a saved NSE JSON file.
//   node src/cli.js dividends.json 2026-12             -> prints the top 50 and writes predictions_2026-12.csv
//   node src/cli.js dividends.json --backtest 2026-10  -> precision/recall at threshold 0.5
import { readFileSync, writeFileSync } from 'node:fs';
import { EOL } from 'node:os';
import { eventsFromRecords, predictMonth, backtestEvents } from './scorePredictionService.js';
import { parseYearMonth, ymToString } from './dates.js';
import { javaDouble } from './format.js';

function usage() {
  console.error('Usage: node src/cli.js <file.json> <YYYY-MM> | <file.json> --backtest <YYYY-MM>');
  process.exit(1);
}

function monthArg(text) {
  const ym = parseYearMonth(text);
  if (!ym) usage();
  return ym;
}

const [file, arg, backtestMonth] = process.argv.slice(2);
if (!file || !arg) usage();

const events = eventsFromRecords(JSON.parse(readFileSync(file, 'utf8')));

if (arg === '--backtest') {
  const r = backtestEvents(events, monthArg(backtestMonth), 0.5);
  console.log(`${r.month}: flagged=${r.flagged} actual=${r.actual} `
    + `precision=${r.precision.toFixed(2)} recall=${r.recall.toFixed(2)}`);
} else {
  const month = monthArg(arg);
  const result = predictMonth(events, month);

  const left = (s, w) => String(s).padEnd(w);
  const right = (s, w) => String(s).padStart(w);
  console.log([left('symbol', 14), left('company', 35), right('score', 6), right('seas', 5),
    right('intv', 5), right('n', 3), left('last_ex', 11), 'exp_amt'].join(' '));
  for (const p of result.slice(0, 50)) {
    console.log([left(p.symbol, 14), left(p.company.slice(0, 35), 35), right(p.score.toFixed(3), 6),
      right(p.seasonal.toFixed(2), 5), right(p.interval.toFixed(2), 5), right(p.historyCount, 3),
      left(p.lastExDate, 11), p.expectedAmount == null ? '-' : javaDouble(p.expectedAmount)].join(' '));
  }

  const lines = ['symbol,company,score,seasonal,interval,n_events,last_exdate,expected_amount'];
  for (const p of result) {
    lines.push([p.symbol, `"${p.company.replaceAll('"', "'")}"`, javaDouble(p.score),
      javaDouble(p.seasonal), javaDouble(p.interval), p.historyCount, p.lastExDate,
      p.expectedAmount == null ? '' : javaDouble(p.expectedAmount)].join(','));
  }
  writeFileSync(`predictions_${ymToString(month)}.csv`, lines.join(EOL) + EOL);
}