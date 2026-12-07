// Runs in its own process (node --test isolates files), so the stub NSE URL below
// is set before config.js is first imported.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const RECORDS = [
  { symbol: 'ABC', comp: 'ABC Ltd', exDate: '05-Jan-2024', subject: 'Interim Dividend - Rs 2', series: 'EQ', extra: 'x' },
  { symbol: 'ABC', comp: 'ABC Ltd', exDate: '08-Jan-2025', subject: 'Interim Dividend - Rs 2', series: 'EQ' },
];

let nse;
let app;
let base;
let lastNseUrl;

before(async () => {
  nse = http.createServer((req, res) => {
    lastNseUrl = new URL(req.url, 'http://x');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(RECORDS));
  });
  await new Promise((r) => nse.listen(0, r));
  process.env.NSE_CORPORATE_ACTIONS_URL = `http://localhost:${nse.address().port}/api/corporates-corporateActions`;

  const { createServer } = await import('../src/server.js');
  app = createServer();
  await new Promise((r) => app.listen(0, r));
  base = `http://localhost:${app.address().port}`;
});

after(() => {
  app?.close();
  nse?.close();
});

const get = (path) => fetch(base + path);

test('health endpoints', async () => {
  const res = await get('/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: 'UP', application: 'zero-web-app', version: '1.0.0' });
});

test('getDividends passes dates to NSE and keeps only known fields', async () => {
  const res = await get('/api/dividends/getDividends?fromDate=01-12-2024&toDate=31-12-2025');
  const body = await res.json();
  assert.equal(body.success, true);
  assert.equal(body.message, 'Dividend records retrieved successfully');
  assert.equal(body.data.length, 2);
  assert.equal(body.data[0].extra, undefined);
  assert.equal(body.data[0].bcEndDate, null);
  assert.equal(lastNseUrl.pathname, '/api/corporates-corporateActions');
  assert.equal(lastNseUrl.searchParams.get('index'), 'equities');
  assert.equal(lastNseUrl.searchParams.get('subject'), 'Dividend');
  assert.equal(lastNseUrl.searchParams.get('from_date'), '01-12-2024');
  assert.equal(lastNseUrl.searchParams.get('to_date'), '31-12-2025');
});

test('prediction endpoints return arrays', async () => {
  for (const path of [
    '/api/dividends/predictions',
    '/api/dividends/predictions?month=2026-01&minScore=0&limit=5',
    '/api/dividends/gemini/predictions?lookbackYears=2&nextXDays=400&useAnnouncementWindow=true',
  ]) {
    const res = await get(path);
    assert.equal(res.status, 200, path);
    assert.ok(Array.isArray(await res.json()), path);
  }
});

test('UI page renders with the submitted filters', async () => {
  const res = await get('/api/dividends/ui?lookbackYears=4&nextXDays=60&useAnnouncementWindow=true');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  const page = await res.text();
  assert.match(page, /upcoming candidates found/);
  assert.match(page, /name="lookbackYears"[^>]*value="4"/);
  assert.match(page, /name="nextXDays"[^>]*value="60"/);
  assert.match(page, /value="true" checked>/);
});

test('bad parameters give 400, unknown paths 404', async () => {
  assert.equal((await get('/api/dividends/predictions?month=2026-1')).status, 400);
  assert.equal((await get('/api/dividends/predictions?limit=-1')).status, 400);
  assert.equal((await get('/api/dividends/gemini/predictions?lookbackYears=abc')).status, 400);
  assert.equal((await get('/api/dividends/ui?useAnnouncementWindow=maybe')).status, 400);
  assert.equal((await get('/nope')).status, 404);
});