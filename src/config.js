// Replaces application.yml. Override any value with an environment variable.
export const config = {
  port: Number(process.env.PORT ?? 8080),
  nseCorporateActionsUrl:
    process.env.NSE_CORPORATE_ACTIONS_URL ??
    'https://www.nseindia.com/api/corporates-corporateActions',
  // History window for the score-based predictor (was nse.corporates.years).
  historyYears: Number(process.env.NSE_HISTORY_YEARS ?? 2),
  // RestTemplate had 15 s connect + 30 s read; fetch has a single overall timeout.
  requestTimeoutMs: Number(process.env.NSE_TIMEOUT_MS ?? 45_000),
};