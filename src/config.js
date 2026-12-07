// Replaces application.yml. Override any value with an environment variable.
const nseCorporateActionsUrl =
  process.env.NSE_CORPORATE_ACTIONS_URL ??
  'https://www.nseindia.com/api/corporates-corporateActions';
const nseOrigin = new URL(nseCorporateActionsUrl).origin;

export const config = {
  port: Number(process.env.PORT ?? 8080),
  nseCorporateActionsUrl,
  // Page loaded first to collect NSE's session cookies.
  nseHomeUrl: process.env.NSE_HOME_URL ?? `${nseOrigin}/`,
  // The NSE page that makes this API call in a real browser.
  nseRefererUrl: process.env.NSE_REFERER_URL ?? `${nseOrigin}/companies-listing/corporate-filings-actions`,
  // How long the session cookies are reused before the homepage is loaded again.
  nseSessionTtlMs: Number(process.env.NSE_SESSION_TTL_MS ?? 5 * 60_000),
  // History window for the score-based predictor (was nse.corporates.years).
  historyYears: Number(process.env.NSE_HISTORY_YEARS ?? 2),
  // RestTemplate had 15 s connect + 30 s read; fetch has a single overall timeout.
  requestTimeoutMs: Number(process.env.NSE_TIMEOUT_MS ?? 45_000),
};