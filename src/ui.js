// Port of templates/dividend-predictions.html (Thymeleaf) as a plain template string.
import { escapeHtml as e, javaDouble } from './format.js';
import { formatDdMmmYyyy, fromIsoDate } from './dates.js';

const displayDate = (iso) => formatDdMmmYyyy(fromIsoDate(iso));
const rupees = (n) => `₹${Number(n).toFixed(2)}`;

function row(p, useAnnouncementWindow) {
  const typeClass = p.dividendType === 'FINAL' ? 'badge-final' : 'badge-interim';
  const confClass = p.confidence === 'HIGH' ? 'conf-high'
    : p.confidence === 'MEDIUM' ? 'conf-medium' : 'conf-low';
  const announceClass = useAnnouncementWindow ? 'text-primary fw-semibold' : 'text-dark';
  const exClass = useAnnouncementWindow ? 'text-dark' : 'text-primary fw-semibold';

  return `
                <tr>
                    <td class="ps-4">
                        <div class="symbol-badge">${e(p.symbol)}</div>
                        <div class="comp-name text-truncate" style="max-width: 240px;">${e(p.companyName)}</div>
                    </td>
                    <td><span class="badge rounded-pill ${typeClass}">${e(p.dividendType)}</span></td>
                    <td><span class="fw-medium ${announceClass}">${e(displayDate(p.expectedAnnounceDate))}</span></td>
                    <td><span class="fw-medium ${exClass}">${e(displayDate(p.expectedExDate))}</span></td>
                    <td class="text-end">
                        <span class="fw-bold text-dark">${e(rupees(p.lastDividendAmount))}</span>
                        <div class="comp-name">Avg: ${e(rupees(p.avgDividendAmount))}</div>
                    </td>
                    <td class="text-center">
                        <span class="fw-semibold">${p.historicalOccurrences} / ${p.lookbackYears} yrs</span>
                        <div class="comp-name">±${e(javaDouble(p.spreadDaysStdDev))}d spread</div>
                    </td>
                    <td class="text-center pe-4">
                        <span class="badge rounded-pill px-3 py-1 ${confClass}">${e(p.confidence)}</span>
                    </td>
                </tr>`;
}

export function renderPredictionsPage({ predictions, lookbackYears, nextXDays, useAnnouncementWindow }) {
  const rows = predictions.length === 0
    ? `
                <tr>
                    <td colspan="7" class="text-center py-5 text-muted">
                        No upcoming dividend predictions found for the selected window.
                    </td>
                </tr>`
    : predictions.map((p) => row(p, useAnnouncementWindow)).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>NSE Upcoming Dividend Predictions</title>
    <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css" rel="stylesheet">
    <style>
        body { background-color: #f8fafc; font-family: system-ui, -apple-system, sans-serif; }
        .table-card { background: #ffffff; border-radius: 10px; box-shadow: 0 2px 10px rgba(0,0,0,0.05); }
        .symbol-badge { font-weight: 700; color: #0f172a; font-size: 0.95rem; }
        .comp-name { font-size: 0.8rem; color: #64748b; }
        .badge-interim { background-color: #e0f2fe; color: #0369a1; }
        .badge-final { background-color: #f3e8ff; color: #7e22ce; }
        .conf-high { background-color: #dcfce7; color: #15803d; }
        .conf-medium { background-color: #fef9c3; color: #a16207; }
        .conf-low { background-color: #f1f5f9; color: #475569; }
    </style>
</head>
<body>

<div class="container py-4">
    <div class="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-3">
        <div>
            <h4 class="mb-0 fw-bold">NSE Dividend Predictions</h4>
            <small class="text-muted">${predictions.length} upcoming candidates found</small>
        </div>

        <form action="/api/dividends/ui" method="get" class="d-flex flex-wrap align-items-center gap-2 bg-white p-2 rounded shadow-sm border">
            <div class="input-group input-group-sm" style="width: 150px;">
                <span class="input-group-text bg-light">Lookback</span>
                <input type="number" name="lookbackYears" class="form-control" min="2" max="5" value="${e(lookbackYears)}">
                <span class="input-group-text bg-light">Yrs</span>
            </div>

            <div class="input-group input-group-sm" style="width: 150px;">
                <span class="input-group-text bg-light">Next</span>
                <input type="number" name="nextXDays" class="form-control" min="7" max="180" value="${e(nextXDays)}">
                <span class="input-group-text bg-light">Days</span>
            </div>

            <div class="form-check form-switch ms-2 me-2">
                <input class="form-check-input" type="checkbox" role="switch" id="announceSwitch"
                       name="useAnnouncementWindow" value="true"${useAnnouncementWindow ? ' checked' : ''}>
                <label class="form-check-label small" for="announceSwitch">By Announce Date</label>
            </div>

            <button type="submit" class="btn btn-sm btn-primary px-3">Filter</button>
        </form>
    </div>

    <div class="table-card overflow-hidden border">
        <div class="table-responsive">
            <table class="table table-hover align-middle mb-0">
                <thead class="table-light text-secondary small text-uppercase">
                <tr>
                    <th class="ps-4">Company</th>
                    <th>Type</th>
                    <th>Est. Announce Date</th>
                    <th>Expected Ex-Date</th>
                    <th class="text-end">Last / Avg Div (₹)</th>
                    <th class="text-center">Track Record</th>
                    <th class="text-center pe-4">Confidence</th>
                </tr>
                </thead>
                <tbody>${rows}
                </tbody>
            </table>
        </div>
    </div>
</div>

</body>
</html>
`;
}