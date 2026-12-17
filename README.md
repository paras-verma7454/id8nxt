# Ops Morning Dashboard

One page plus one API route over thirty days of service usage, built for an operations lead's ten-minute morning check: what needs attention, what's slow, and what it costs.

![The dashboard running against the sample data](docs/screenshot.jpg)

Stack: Next.js 16 (App Router), TypeScript, plain CSS, Vitest, and Recharts for the trend charts. No database, no auth.

## Run it

Setup once:

```
npm install
```

Then:

```
npm run dev
```

Open http://localhost:3000.

```
npm test        # 25 tests
npm run build   # production build (then npm start)
```

## What the page shows

- **Morning brief** - up to three plain-language lines computed over the whole dataset: the service whose error rate is worsening the most (with a region-specific "what to check" hint), the latest day's spend, and the traffic move. It is global on purpose: filtering the page never hides a broader warning.
- **Three decision numbers** - error rate (with the absolute error count), slowest response, and spend, each with a delta against the previous window. Requests appears as a smaller context stat.
- **Trends** - daily requests and daily error rate as two stacked charts sharing an x-axis, each with its own scale (no dual axis).
- **Filters** - service and 7/14/30-day presets, applied to the cards, charts and table only.
- **Service table** - per service: requests, error rate, slowest response, spend, and a requests sparkline; sortable.
- **Data notes** - a chip in the header that expands into every adjustment the pipeline made to the raw data.

On the sample data the brief reads:

> search error rate is 4.2x its usual level (2.7% of requests failed in the last 7 days vs a 0.6% median baseline); slowest response 1.4s.
> check recent deploys and error logs for search in ap-southeast-1

## The data isn't clean

The input has rough edges. All of them are handled in `lib/clean.ts` and surfaced in the UI's Data notes chip, never silently:

| Issue found | Handling |
| --- | --- |
| 2026-10-12 `payments-api` appears twice, identical | exact duplicate removed |
| 2026-10-19 row labeled `Payments-API` carries web-gateway's profile (588k requests, 46 ms) and web-gateway has no row that day | reassigned to web-gateway after a leave-one-out median match with a p95 sanity gate, and noted |
| 2026-10-05 `media-resize` and 2026-10-15 `auth-api` have no response time | kept for requests/errors/cost, excluded from latency stats, counted in notes |
| 2026-10-09 `search` cost is negative (-130.28) | kept as a credit in totals, flagged, rendered as a credit |
| rows out of date order | sorted by date |
| weekend traffic roughly halves | baselines use medians, never means |

Invalid records (bad dates, non-numeric counts, unknown services) would be dropped and counted; none occur in the sample.

## Decisions

**Metrics**
- Error rate is weighted: total errors / total requests, never the mean of daily rates.
- Slowest response is the worst service-day p95 in the window. The dataset only has one p95 per service per day, so a true window percentile isn't computable; the UI says "slowest response" and the API exposes the worst service.
- Deltas compare against the previous equal-length window: percentage points for error rate, relative percent for requests/spend/latency, and omitted when that window falls outside the data.

**Morning brief**
- Always computed on the full dataset, independent of filters.
- Alert: the last 7 days' error rate vs the median of the prior 23 days, fired at 2x or more (`INSIGHT_THRESHOLD`), ranked by ratio, then recent errors, then name.
- Spend: latest day, top service. Traffic: latest day vs the prior 7-day median, naming the service with the largest relative drop.
- "Latest day" is the max date in the data, not the wall clock.

**API**
- `GET /api/dashboard?service=&from=&to=` - 400 for malformed dates, `from > to`, or an unknown service; valid but out-of-range dates are clamped. Errors share one shape: `{ error: { code, message } }`.
- The file is loaded and cleaned once per process; a missing or corrupt file returns a JSON 500 instead of crashing.

## Tests

25 tests across three files:
- `lib/clean.test.ts` - duplicate collapse, reassignment, the no-duplicate-keys invariant, null latency and negative cost retention, invalid records, and a run against the real data file (240 rows after cleaning).
- `lib/aggregate.test.ts` - weighted error rate, percentage-point deltas, empty windows, tie-breaks, brief ranking and zero baselines.
- `lib/api.test.ts` - 400s for bad input, clamping, and service filtering.

## Layout

```
app/page.tsx            the dashboard page
app/api/dashboard/      the API route
components/             brief, KPI cards, charts, controls, table
lib/clean.ts            validation and cleaning pipeline
lib/aggregate.ts        metrics, series, deltas
lib/brief.ts            morning brief generation
lib/types.ts            the shared contract
data/service-usage.json the provided sample data
SPEC.md                 the build contract this was built from
```

## What I'd do differently

I'd compute latency percentiles from raw samples instead of the pre-aggregated daily p95 values: with one p95 per service per day, the honest window metric is "worst day", and a real percentile would make services properly comparable. Related: I'd move validation upstream into ingestion so the dashboard isn't doing janitor work, and mail the brief at 7am instead of waiting for someone to open a page.
