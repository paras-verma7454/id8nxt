# SPEC: Ops Morning Dashboard (internal build contract)

This is the build contract for parallel workstreams. Read it fully before coding.
Shared types live in `lib/types.ts`; the API response shape is `DashboardResponse` there.

## 0. Ground rules

- Stack: Next.js 16 (App Router), TypeScript, plain CSS, Vitest. No UI library; the trend charts use Recharts.
- Data: `data/service-usage.json` (committed copy of the provided file).
- Dates are ISO strings (`YYYY-MM-DD`) compared lexicographically. Never `new Date(string)`.
  If a day number is needed, use `Date.UTC(y, m - 1, d)`.
- No secrets, no employer code.
- Only edit the files you own (see section 10). Do not touch `package.json`, `tsconfig.json`,
  `vitest.config.ts`, or git state.
- Windows + PowerShell. Use forward slashes in imports.
- Do not run `npm install`; dependencies are already installed.

## 1. Dataset facts

- 30 days: 2026-10-01 .. 2026-10-30. 8 services, 4 regions, 241 raw records (240 expected).
- Services: auth-api, ledger, media-resize, notifications, payments-api, reports, search, web-gateway.
- Known rough edges: exact duplicate (2026-10-12 payments-api), mislabeled row
  (2026-10-19 "Payments-API" carries web-gateway's profile and web-gateway is missing that day),
  null p95 (2026-10-05 media-resize, 2026-10-15 auth-api), negative cost (2026-10-09 search -130.28),
  out-of-order rows, weekend traffic skew.
- Region per service: search ap-southeast-1, reports eu-west-1, media-resize us-east-1,
  the rest ap-south-1.

## 2. Pipeline: `lib/clean.ts`

`export function cleanUsage(raw: unknown): { rows: CleanRow[]; notes: DataNote[] }`

1. Parse/validate each record (see section 8 for field rules). Invalid records are dropped
   and counted in an `invalid_record` note.
2. Lowercase `service`. Names not in `CANONICAL_SERVICES` are invalid records.
3. Exact duplicates (all fields equal) are dropped first, `duplicate` note.
4. For remaining `(date, service)` collisions:
   - `m_s` = median of that service's `requests`, excluding every row of that date
     (leave-one-out).
   - Keep the row minimizing `|ln(requests / m_s)|`; tie -> earlier original index.
   - Each losing row: candidates are canonical services with no row on that date;
     score `d = |ln(requests / m_candidate)|`; eligible if `d <= ln(2)` and (when both
     p95 values are non-null) the row's p95 is within `[0.25x, 4x]` the candidate's
     median p95.
   - Reassign if exactly one candidate is eligible, or the best is >= 0.1 better than
     the runner-up; otherwise drop. Notes: `reassigned` or `dropped_collision`.
5. Sort rows by date.
6. Notes are aggregated by type: `{ type, count, dates, message }`.

## 3. Aggregation: `lib/aggregate.ts`

`export function buildDashboard(rows: CleanRow[], notes: DataNote[], query: { service: ServiceName | null; from: string; to: string }): DashboardResponse`

Window = `[from, to]` inclusive; `days` = inclusive day count. All figures respect the
service filter except `brief` and `notes`.

- Error rate = `sum(errors) / sum(requests)` (weighted, never mean of daily rates).
- Slowest response = max service-day `p95_ms` in window; worst = owning service.
  Ties: higher error rate, then name.
- Spend = sum of cost; top = highest-spend service (ties: name).
- Requests = sum.
- Series: one point per date in window. `p95Ms` = max non-null across services that day
  (All view) or the service's own p95. `errorRate` = weighted per day.
- Service stats: window sums per service; `p95Ms` = max non-null (null if all null);
  `spark` = daily requests within the window.
- Deltas vs the previous equal-length window: `requests/spend/slowestResponse` = relative
  percent change; `errorRate` = percentage points. `null` when the previous window falls
  outside the data.
- Empty window -> zeros, `worst`/`top` null, empty series.

## 4. Morning brief: `lib/brief.ts`

`export function buildBrief(rows: CleanRow[]): BriefLine[]`

Always computed on the full dataset. "Latest day" = max date in the data, labeled.

- Alert line: per service, recent 7-day error rate vs median daily error rate of the prior
  23 days; ratio = recent / baseline (guard baseline <= 0). Fire at
  `ratio >= INSIGHT_THRESHOLD`. Rank by ratio desc, then recent errors desc, then name.
  Show the service's max daily p95 over the last 7 days. Hint:
  `check recent deploys and error logs for {service} in {region}` where region = the
  service's single region, or (if several) the region with the most errors in the last
  7 days (ties: requests desc, then name).
- Spend line: latest day spend and top service by spend that day.
- Traffic line: latest day total requests vs median of the prior 7 daily totals (percent).
  Worst service = largest relative decrease vs its prior 7-day median; if none decreased,
  largest relative increase. Ties: larger absolute delta, then name.
- Max 3 lines. Formatting: plain language, no "p95" in text ("slowest response 1.4s").

## 5. API: `app/api/dashboard/route.ts`

`GET /api/dashboard?service=&from=&to=` -> `DashboardResponse`.

- Load and clean the data once, at module level (cached). Missing/corrupt file -> 500.
- Defaults: `from`/`to` = data bounds.
- `service` must be one of the canonical 8 (case-insensitive) else 400 `SERVICE_NOT_FOUND`.
- Malformed date or `from > to` -> 400 `BAD_REQUEST`. Valid but out-of-bounds -> clamp.
- All errors use `ApiError` shape: `{ error: { code, message } }`.

## 6. UI: `app/page.tsx` (+ `components/`, `app/globals.css`)

Order: header (title + data-notes chip) -> morning brief -> KPI row -> chart pair ->
controls (service select, 7/14/30 presets) -> service table.

- Three primary KPI cards: Error rate (with absolute error count), Slowest response,
  Spend. Requests is a smaller context stat, not a fourth equal card.
- Chart: two stacked charts sharing an x-axis via matched margins, rendered with Recharts:
  daily requests (area) and daily error rate (line). Separate scales, no dual axis.
- Copy: plain language. Never show "p95" in UI text.
- Delta color: error rate up and slowest response up = red; spend up = amber; requests
  neutral gray (warning style only when down more than 20%).
- Empty states: no rows -> "No data for this filter"; single day -> no sparklines;
  all-null latency -> "latency unavailable"; negative-only window -> formatted as a
  credit ("-$130 credit").
- Error state: render the API error message; never a blank page.
- Accessibility: native labeled controls, table caption and `th scope`, SVG
  `role="img"` + `aria-label` (sparklines `aria-hidden`), visible focus, >= 4.5:1 text
  contrast, never color alone (arrows + text).
- Responsive at 375 / 768 / 1280.
- Fetch `/api/dashboard` on mount and when filters change. The API may not exist yet in
  your worktree phase: handle a failed fetch with the error state; do not mock data in
  production code.

## 7. Tests (5 total)

1. `lib/clean.test.ts`: duplicate collapsed; 2026-10-19 row reassigned to web-gateway and
   noted; invariant: no duplicate `(date, service)` keys. Also run against the real file:
   240 rows after cleaning.
2. `lib/clean.test.ts`: null p95 keeps requests/cost and drops out of latency stats;
   negative cost retained and noted.
3. `lib/aggregate.test.ts`: weighted error rate differs from the mean of daily rates on a
   crafted fixture; deltaPp computed in percentage points.
4. `lib/aggregate.test.ts` (brief): fires for a crafted worsening service, not for a stable
   one; zero baseline produces no line; ranking tie-breaks deterministic.
5. `lib/api.test.ts` (main workstream): bad date -> 400, unknown service -> 400,
   out-of-bounds clamped, `?service=search` returns only search rows.

## 8. Field validation rules

- `date`: matches `YYYY-MM-DD` and is a real date in 2026-01-01..2030-12-31.
- `service`, `region`: non-empty strings.
- `requests`, `errors`: integers in `[0, 1e9]`.
- `p95_ms`: null or number in `[0, 600000]`.
- `cost_usd`: finite number in `[-1e6, 1e6]`.

## 9. Commands

- Run app: `npm run dev` (http://localhost:3000)
- Tests: `npm test` (or `npx vitest run <file>`)
- Typecheck: `npm run typecheck`
- Build: `npm run build`

## 10. File ownership

| Workstream | Owns |
| --- | --- |
| Data agent | `lib/clean.ts`, `lib/clean.test.ts` |
| Aggregate agent | `lib/aggregate.ts`, `lib/brief.ts`, `lib/aggregate.test.ts` |
| UI agent | `app/page.tsx`, `app/globals.css`, `components/**` |
| Main | everything else (`lib/types.ts`, API route, `lib/api.test.ts`, config, README) |
