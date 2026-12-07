// Replaces StockApplication, DividendController, HealthController and GlobalExceptionHandler.
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { config } from './config.js';
import { getDividends } from './nseDividendService.js';
import { predictUpcomingDividends } from './seasonalPredictionService.js';
import { predict } from './scorePredictionService.js';
import { renderPredictionsPage } from './ui.js';
import { nextMonth, parseYearMonth } from './dates.js';

class BadRequestError extends Error {}

// ------------------------------------------------------------ query parameters

function stringParam(query, name) {
  const raw = query.get(name);
  return raw == null || raw.trim() === '' ? undefined : raw;
}

function intParam(query, name, defaultValue) {
  const raw = stringParam(query, name);
  if (raw === undefined) return defaultValue;
  if (!/^[+-]?\d+$/.test(raw.trim())) throw new BadRequestError(`Parameter '${name}' must be an integer`);
  return Number(raw.trim());
}

function numberParam(query, name, defaultValue) {
  const raw = stringParam(query, name);
  if (raw === undefined) return defaultValue;
  const value = Number(raw.trim());
  if (!Number.isFinite(value)) throw new BadRequestError(`Parameter '${name}' must be a number`);
  return value;
}

function boolParam(query, name, defaultValue) {
  const raw = stringParam(query, name);
  if (raw === undefined) return defaultValue;
  const value = raw.trim().toLowerCase();
  if (['true', 'on', 'yes', '1'].includes(value)) return true;
  if (['false', 'off', 'no', '0'].includes(value)) return false;
  throw new BadRequestError(`Parameter '${name}' must be true or false`);
}

function seasonalParams(query) {
  return [
    intParam(query, 'lookbackYears', 3),
    intParam(query, 'nextXDays', 30),
    boolParam(query, 'useAnnouncementWindow', false),
  ];
}

// ------------------------------------------------------------ routes (all GET)

const routes = {
  '/api/health': async () => json({ status: 'UP', application: 'zero-web-app', version: '1.0.0' }),

  '/actuator/health': async () => json({ status: 'UP' }),

  // Dates are dd-MM-yyyy, e.g. ?fromDate=01-12-2024&toDate=31-12-2025
  '/api/dividends/getDividends': async (query) => json({
    success: true,
    message: 'Dividend records retrieved successfully',
    data: await getDividends(stringParam(query, 'fromDate'), stringParam(query, 'toDate')),
  }),

  // ?month=yyyy-MM (default next month)&minScore=0.3&limit=50
  '/api/dividends/predictions': async (query) => {
    const monthText = stringParam(query, 'month');
    const month = monthText === undefined ? nextMonth() : parseYearMonth(monthText.trim());
    if (!month) throw new BadRequestError("Parameter 'month' must be yyyy-MM");
    const limit = intParam(query, 'limit', 50);
    if (limit < 0) throw new BadRequestError("Parameter 'limit' must not be negative");
    return json(await predict(month, numberParam(query, 'minScore', 0.3), limit));
  },

  // ?lookbackYears=3&nextXDays=30&useAnnouncementWindow=false
  '/api/dividends/gemini/predictions': async (query) =>
    json(await predictUpcomingDividends(...seasonalParams(query))),

  '/api/dividends/ui': async (query) => {
    const [lookbackYears, nextXDays, useAnnouncementWindow] = seasonalParams(query);
    const predictions = await predictUpcomingDividends(lookbackYears, nextXDays, useAnnouncementWindow);
    return html(renderPredictionsPage({ predictions, lookbackYears, nextXDays, useAnnouncementWindow }));
  },
};

// ------------------------------------------------------------ responses

const json = (body, status = 200) => ({ status, type: 'application/json', body: JSON.stringify(body) });
const html = (body) => ({ status: 200, type: 'text/html', body });

const errorBody = (status, message, errorCode) =>
  json({ success: false, message, errorCode, timestamp: new Date().toISOString() }, status);

async function handle(req) {
  const url = new URL(req.url, 'http://localhost');
  const route = routes[url.pathname];
  if (!route) return errorBody(404, 'Not found', 'NOT_FOUND');
  if (req.method !== 'GET') return errorBody(405, 'Method not allowed', 'METHOD_NOT_ALLOWED');
  try {
    return await route(url.searchParams);
  } catch (err) {
    if (err instanceof BadRequestError) return errorBody(400, err.message, 'BAD_REQUEST');
    console.error(`${req.method} ${req.url} failed:`, err);
    return errorBody(500, 'Internal server error', 'INTERNAL_SERVER_ERROR');
  }
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const { status, type, body } = await handle(req);
    res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8` });
    res.end(body);
  });
}

// Start listening only when run directly (node src/server.js), not when imported by tests.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  createServer().listen(config.port, () => {
    console.log(`Stock Analyser listening on http://localhost:${config.port}`);
    console.log(`UI: http://localhost:${config.port}/api/dividends/ui`);
  });
}