// Port of NseDividendService: fetches dividend corporate actions live from NSE.
//
// NSE's bot protection (Akamai) rejects API calls that lack the cookies its web pages set,
// so this first loads the NSE homepage like a browser, keeps the cookies it returns, and
// sends them with every API call. The cookies are reused for a few minutes; a 401 or 403
// throws them away and retries once with fresh ones.
import { config } from './config.js';

// The fields DividendResponse kept; anything else NSE sends is dropped.
const FIELDS = [
  'bcEndDate', 'bcStartDate', 'caBroadcastDate', 'comp', 'exDate', 'faceVal', 'ind',
  'isin', 'ndEndDate', 'ndStartDate', 'recDate', 'series', 'subject', 'symbol',
];

// Headers a desktop Chrome sends. fetch adds Accept-Encoding and decompresses by itself.
const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
    'Chrome/140.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  'sec-ch-ua': '"Chromium";v="140", "Not=A?Brand";v="24", "Google Chrome";v="140"',
  'sec-ch-ua-mobile': '?0',
  'sec-ch-ua-platform': '"Windows"',
};

// Loading the homepage as a top-level page visit.
const PAGE_HEADERS = {
  ...BROWSER_HEADERS,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Upgrade-Insecure-Requests': '1',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-User': '?1',
};

// Calling the API the way NSE's own corporate-actions page does.
const API_HEADERS = {
  ...BROWSER_HEADERS,
  Accept: 'application/json, text/plain, */*',
  'Sec-Fetch-Dest': 'empty',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Site': 'same-origin',
};

// ------------------------------------------------------------ session cookies

let session = null; // { cookies: Map<name, value>, createdAt: ms }
let pendingSession = null; // shared while a homepage request is in flight

/** Adds the response's Set-Cookie values to the jar (Akamai refreshes some on every call). */
function storeCookies(cookies, response) {
  for (const header of response.headers.getSetCookie()) {
    const pair = header.split(';', 1)[0];
    const eq = pair.indexOf('=');
    if (eq > 0) cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
}

const cookieHeader = (cookies) => [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');

async function openSession() {
  const response = await fetch(config.nseHomeUrl, {
    headers: PAGE_HEADERS,
    signal: AbortSignal.timeout(config.requestTimeoutMs),
  });
  await response.arrayBuffer(); // read the page so the connection is released
  if (!response.ok) {
    throw new Error(`NSE homepage request failed with HTTP ${response.status}: ${config.nseHomeUrl}`);
  }
  const cookies = new Map();
  storeCookies(cookies, response);
  if (cookies.size === 0) console.warn('NSE homepage set no cookies; the API call may be blocked');
  return { cookies, createdAt: Date.now() };
}

async function getSession() {
  if (session && Date.now() - session.createdAt < config.nseSessionTtlMs) return session;
  pendingSession ??= openSession().finally(() => { pendingSession = null; });
  session = await pendingSession;
  return session;
}

/** Forgets the cookies, so the next call loads the homepage again. */
export function resetNseSession() {
  session = null;
}

// ------------------------------------------------------------ API

function toDividendRecord(raw) {
  const record = {};
  for (const field of FIELDS) {
    const value = raw?.[field];
    record[field] = value == null ? null : String(value);
  }
  return record;
}

async function callApi(url) {
  const { cookies } = await getSession();
  const response = await fetch(url, {
    headers: { ...API_HEADERS, Referer: config.nseRefererUrl, Cookie: cookieHeader(cookies) },
    signal: AbortSignal.timeout(config.requestTimeoutMs),
  });
  storeCookies(cookies, response);
  return response;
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

  let response = await callApi(url);
  if (response.status === 401 || response.status === 403) {
    // The cookies expired or were never accepted: get new ones and try once more.
    await response.arrayBuffer();
    resetNseSession();
    response = await callApi(url);
  }
  if (!response.ok) {
    throw new Error(`NSE request failed with HTTP ${response.status}: ${url}`);
  }

  const text = await response.text();
  if (!text.trim()) return [];
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    // Akamai sometimes answers 200 with an HTML challenge page instead of JSON.
    resetNseSession();
    throw new Error(`NSE returned non-JSON content (blocked?): ${text.slice(0, 120)}`);
  }
  if (body == null) return [];
  if (!Array.isArray(body)) {
    throw new Error('Unexpected NSE response: expected a JSON array');
  }
  return body.map(toDividendRecord);
}