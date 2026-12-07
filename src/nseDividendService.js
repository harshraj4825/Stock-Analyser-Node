// Port of NseDividendService: fetches dividend corporate actions live from NSE.
import { config } from './config.js';

// The fields DividendResponse kept; anything else NSE sends is dropped.
const FIELDS = [
  'bcEndDate', 'bcStartDate', 'caBroadcastDate', 'comp', 'exDate', 'faceVal', 'ind',
  'isin', 'ndEndDate', 'ndStartDate', 'recDate', 'series', 'subject', 'symbol',
];

// NSE rejects requests that do not look like they come from a browser.
const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
    'Chrome/140.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  Referer: 'https://www.nseindia.com/',
  'Accept-Language': 'en-US,en;q=0.9',
};

function toDividendRecord(raw) {
  const record = {};
  for (const field of FIELDS) {
    const value = raw?.[field];
    record[field] = value == null ? null : String(value);
  }
  return record;
}

/**
 * @param {string} [fromDate] dd-MM-yyyy
 * @param {string} [toDate]   dd-MM-yyyy
 */
export async function getDividends(fromDate, toDate) {
  const url = new URL(config.nseCorporateActionsUrl);
  url.searchParams.append('index', 'equities');
  url.searchParams.append('subject', 'Dividend');
  if (fromDate?.trim()) url.searchParams.append('from_date', fromDate);
  if (toDate?.trim()) url.searchParams.append('to_date', toDate);

  const response = await fetch(url, {
    headers: HEADERS,
    signal: AbortSignal.timeout(config.requestTimeoutMs),
  });
  if (!response.ok) {
    throw new Error(`NSE request failed with HTTP ${response.status}: ${url}`);
  }

  const text = await response.text();
  if (!text.trim()) return [];
  const body = JSON.parse(text);
  if (body == null) return [];
  if (!Array.isArray(body)) {
    throw new Error('Unexpected NSE response: expected a JSON array');
  }
  return body.map(toDividendRecord);
}