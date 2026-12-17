// Dashboard aggregation: turns cleaned rows into the DashboardResponse
// consumed by the API route and UI (SPEC section 3).

import type {
  CleanRow,
  DashboardResponse,
  DataNote,
  SeriesPoint,
  ServiceName,
  ServiceStat,
} from "./types";
import { CANONICAL_SERVICES } from "./types";
import { buildBrief } from "./brief";

const DAY_MS = 86_400_000;

// Day arithmetic goes through Date.UTC; dates are never parsed with
// `new Date(string)` (SPEC section 0).
function utcDay(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function isoDay(ms: number): string {
  const date = new Date(ms);
  const y = String(date.getUTCFullYear()).padStart(4, "0");
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDays(iso: string, offset: number): string {
  return isoDay(utcDay(iso) + offset * DAY_MS);
}

function sumBy<T>(items: T[], pick: (item: T) => number): number {
  let total = 0;
  for (const item of items) total += pick(item);
  return total;
}

// Relative percent change. A zero baseline has no meaningful percentage:
// 0 -> 0 counts as no change, anything else is null.
function relativePct(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / previous) * 100;
}

function maxP95(rows: CleanRow[]): number | null {
  let result: number | null = null;
  for (const row of rows) {
    if (row.p95Ms !== null && (result === null || row.p95Ms > result)) result = row.p95Ms;
  }
  return result;
}

function dateBounds(rows: CleanRow[]): { min: string; max: string } | null {
  if (rows.length === 0) return null;
  let min = rows[0].date;
  let max = rows[0].date;
  for (const row of rows) {
    if (row.date < min) min = row.date;
    if (row.date > max) max = row.date;
  }
  return { min, max };
}

export function buildDashboard(
  rows: CleanRow[],
  notes: DataNote[],
  query: { service: ServiceName | null; from: string; to: string }
): DashboardResponse {
  const { service, from, to } = query;
  const ordered = utcDay(from) <= utcDay(to);
  const days = ordered ? Math.round((utcDay(to) - utcDay(from)) / DAY_MS) + 1 : 0;

  const scopeRows = service ? rows.filter((row) => row.service === service) : rows;
  const windowRows = ordered
    ? scopeRows.filter((row) => row.date >= from && row.date <= to)
    : [];

  const requests = sumBy(windowRows, (row) => row.requests);
  const errors = sumBy(windowRows, (row) => row.errors);
  const spend = sumBy(windowRows, (row) => row.costUsd);
  // Weighted rate: total errors / total requests, never the mean of daily rates.
  const errorRate = requests > 0 ? errors / requests : 0;

  // Slowest service-day response in the window.
  // Ties: higher error rate for that row, then service name.
  let slowest: { service: ServiceName; valueMs: number; errorRate: number } | null = null;
  for (const row of windowRows) {
    if (row.p95Ms === null) continue;
    const rowRate = row.requests > 0 ? row.errors / row.requests : 0;
    if (
      slowest === null ||
      row.p95Ms > slowest.valueMs ||
      (row.p95Ms === slowest.valueMs &&
        (rowRate > slowest.errorRate ||
          (rowRate === slowest.errorRate && row.service < slowest.service)))
    ) {
      slowest = { service: row.service, valueMs: row.p95Ms, errorRate: rowRate };
    }
  }

  const spendByService = new Map<ServiceName, number>();
  const requestsByService = new Map<ServiceName, number>();
  const errorsByService = new Map<ServiceName, number>();
  for (const row of windowRows) {
    spendByService.set(row.service, (spendByService.get(row.service) ?? 0) + row.costUsd);
    requestsByService.set(row.service, (requestsByService.get(row.service) ?? 0) + row.requests);
    errorsByService.set(row.service, (errorsByService.get(row.service) ?? 0) + row.errors);
  }

  // Highest spend, ties broken by name.
  let topSpend: { service: ServiceName; value: number } | null = null;
  for (const [name, value] of spendByService) {
    if (
      topSpend === null ||
      value > topSpend.value ||
      (value === topSpend.value && name < topSpend.service)
    ) {
      topSpend = { service: name, value };
    }
  }

  // Worst error-rate service: highest weighted rate among services with
  // traffic, ties broken by name.
  let worstError: { service: ServiceName; value: number } | null = null;
  for (const [name, serviceRequests] of requestsByService) {
    if (serviceRequests <= 0) continue;
    const rate = (errorsByService.get(name) ?? 0) / serviceRequests;
    if (
      worstError === null ||
      rate > worstError.value ||
      (rate === worstError.value && name < worstError.service)
    ) {
      worstError = { service: name, value: rate };
    }
  }

  // Deltas vs the previous equal-length window. Null when that window is
  // not fully inside the data bounds.
  let deltaRequests: number | null = null;
  let deltaErrorRate: number | null = null;
  let deltaSlowest: number | null = null;
  let deltaSpend: number | null = null;

  const bounds = dateBounds(rows);
  if (ordered && days > 0 && bounds !== null) {
    const prevFrom = addDays(from, -days);
    const prevTo = addDays(from, -1);
    if (prevFrom >= bounds.min && prevTo <= bounds.max) {
      const prevRows = scopeRows.filter((row) => row.date >= prevFrom && row.date <= prevTo);
      const prevRequests = sumBy(prevRows, (row) => row.requests);
      const prevErrors = sumBy(prevRows, (row) => row.errors);
      const prevSpend = sumBy(prevRows, (row) => row.costUsd);
      const prevRate = prevRequests > 0 ? prevErrors / prevRequests : 0;
      const prevSlowest = maxP95(prevRows);

      deltaRequests = relativePct(requests, prevRequests);
      deltaSpend = relativePct(spend, prevSpend);
      deltaSlowest =
        slowest !== null && prevSlowest !== null
          ? relativePct(slowest.valueMs, prevSlowest)
          : null;
      // Percentage points, and only when there is a previous rate to compare to.
      deltaErrorRate = prevRequests > 0 ? (errorRate - prevRate) * 100 : null;
    }
  }

  // One series point per date in the window; empty when nothing matched.
  const series: SeriesPoint[] = [];
  if (ordered && days > 0 && windowRows.length > 0) {
    for (let i = 0; i < days; i++) {
      const date = addDays(from, i);
      const dayRows = windowRows.filter((row) => row.date === date);
      const dayRequests = sumBy(dayRows, (row) => row.requests);
      const dayErrors = sumBy(dayRows, (row) => row.errors);
      series.push({
        date,
        requests: dayRequests,
        errors: dayErrors,
        errorRate: dayRequests > 0 ? dayErrors / dayRequests : 0,
        p95Ms: maxP95(dayRows),
        spend: sumBy(dayRows, (row) => row.costUsd),
      });
    }
  }

  const universe: ServiceName[] = service
    ? [service]
    : CANONICAL_SERVICES.filter((name) => rows.some((row) => row.service === name));

  const services: ServiceStat[] = universe.map((name) => {
    const serviceRows = windowRows.filter((row) => row.service === name);
    const serviceRequests = sumBy(serviceRows, (row) => row.requests);
    const serviceErrors = sumBy(serviceRows, (row) => row.errors);

    const spark: number[] = [];
    if (ordered && days > 0) {
      for (let i = 0; i < days; i++) {
        const date = addDays(from, i);
        spark.push(
          sumBy(
            serviceRows.filter((row) => row.date === date),
            (row) => row.requests
          )
        );
      }
    }

    return {
      name,
      requests: serviceRequests,
      errorRate: serviceRequests > 0 ? serviceErrors / serviceRequests : 0,
      p95Ms: maxP95(serviceRows),
      spend: sumBy(serviceRows, (row) => row.costUsd),
      spark,
    };
  });

  return {
    window: { from, to, days },
    kpis: {
      requests: { value: requests, deltaPct: deltaRequests },
      errorRate: {
        value: errorRate,
        errors,
        deltaPp: deltaErrorRate,
        worst: worstError,
      },
      slowestResponse: {
        valueMs: slowest ? slowest.valueMs : null,
        deltaPct: deltaSlowest,
        worst: slowest ? { service: slowest.service, valueMs: slowest.valueMs } : null,
      },
      spend: { value: spend, deltaPct: deltaSpend, top: topSpend },
    },
    // Brief and notes are intentionally independent of the filter/window.
    brief: buildBrief(rows),
    services,
    series,
    notes: [...notes],
  };
}
