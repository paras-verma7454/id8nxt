// Morning brief: up to three plain-language lines for the ops dashboard.
// Brief lines are always computed on the full dataset, ignoring the
// dashboard's service filter and date window (SPEC section 4).

import type { BriefLine, CleanRow, ServiceName } from "./types";
import { INSIGHT_THRESHOLD } from "./types";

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

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function formatPct(fraction: number, digits = 1): string {
  return `${(fraction * 100).toFixed(digits)}%`;
}

// Latency in plain language: the word "p95" must never reach the UI.
function formatMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`;
}

function formatUsd(value: number): string {
  const amount = Math.abs(value).toFixed(2);
  return value < 0 ? `-$${amount}` : `$${amount}`;
}

function compareNames(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

interface AlertCandidate {
  service: ServiceName;
  ratio: number;
  recentRate: number;
  recentErrors: number;
  baseline: number;
  maxP95: number | null;
  region: string | null;
}

// Region for the hint: the service's single region, or when it spans
// several, the one with the most errors in the last 7 days
// (ties: requests desc, then name).
function pickRegion(serviceRows: CleanRow[], recentFrom: string, latest: string): string | null {
  const regions = [...new Set(serviceRows.map((row) => row.region))];
  if (regions.length === 0) return null;
  if (regions.length === 1) return regions[0];

  const stats = new Map<string, { errors: number; requests: number }>();
  for (const row of serviceRows) {
    if (row.date < recentFrom || row.date > latest) continue;
    const entry = stats.get(row.region) ?? { errors: 0, requests: 0 };
    entry.errors += row.errors;
    entry.requests += row.requests;
    stats.set(row.region, entry);
  }

  const ranked = [...stats.entries()].sort(
    (a, b) =>
      b[1].errors - a[1].errors || b[1].requests - a[1].requests || compareNames(a[0], b[0])
  );
  return ranked.length > 0 ? ranked[0][0] : [...regions].sort(compareNames)[0];
}

function alertLine(rows: CleanRow[], latest: string): BriefLine | null {
  const recentFrom = addDays(latest, -6);
  const priorFrom = addDays(latest, -29);
  const priorTo = addDays(latest, -7);

  const services = [...new Set(rows.map((row) => row.service))];
  const candidates: AlertCandidate[] = [];

  for (const service of services) {
    const serviceRows = rows.filter((row) => row.service === service);
    const recentRows = serviceRows.filter((row) => row.date >= recentFrom && row.date <= latest);
    const recentRequests = sumBy(recentRows, (row) => row.requests);
    const recentErrors = sumBy(recentRows, (row) => row.errors);

    // Median of the service's daily error rates over the prior 23 days.
    // Days without rows are skipped; a missing history leaves the median
    // at zero, which never alerts (baseline guard below).
    const dailyRates: number[] = [];
    for (let date = priorFrom; date <= priorTo; date = addDays(date, 1)) {
      const dayRows = serviceRows.filter((row) => row.date === date);
      if (dayRows.length === 0) continue;
      const requests = sumBy(dayRows, (row) => row.requests);
      const errors = sumBy(dayRows, (row) => row.errors);
      dailyRates.push(requests > 0 ? errors / requests : 0);
    }
    // Require a real baseline before alerting; one or two days is noise, not a baseline.
    if (dailyRates.length < 7) continue;
    const baseline = median(dailyRates);
    if (baseline <= 0) continue;

    const recentRate = recentRequests > 0 ? recentErrors / recentRequests : 0;
    const ratio = recentRate / baseline;
    if (ratio < INSIGHT_THRESHOLD) continue;

    const p95s = recentRows
      .map((row) => row.p95Ms)
      .filter((value): value is number => value !== null);

    candidates.push({
      service,
      ratio,
      recentRate,
      recentErrors,
      baseline,
      maxP95: p95s.length > 0 ? Math.max(...p95s) : null,
      region: pickRegion(serviceRows, recentFrom, latest),
    });
  }

  // Rank: ratio desc, then recent errors desc, then name.
  candidates.sort(
    (a, b) =>
      b.ratio - a.ratio || b.recentErrors - a.recentErrors || compareNames(a.service, b.service)
  );

  const best = candidates[0];
  if (!best) return null;

  const parts = [
    `${best.service} error rate is ${best.ratio.toFixed(1)}x its usual level ` +
      `(${formatPct(best.recentRate)} of requests failed in the last 7 days vs a ` +
      `${formatPct(best.baseline)} median baseline)`,
  ];
  if (best.maxP95 !== null) parts.push(`slowest response ${formatMs(best.maxP95)}`);

  const line: BriefLine = { kind: "alert", text: `${parts.join("; ")}.` };
  if (best.region) {
    line.hint = `check recent deploys and error logs for ${best.service} in ${best.region}`;
  }
  return line;
}

function spendLine(rows: CleanRow[], latest: string): BriefLine {
  const dayRows = rows.filter((row) => row.date === latest);
  const total = sumBy(dayRows, (row) => row.costUsd);

  const byService = new Map<ServiceName, number>();
  for (const row of dayRows) {
    byService.set(row.service, (byService.get(row.service) ?? 0) + row.costUsd);
  }

  // Top service by spend, ties broken by name.
  let top: { service: ServiceName; value: number } | null = null;
  for (const [service, value] of byService) {
    if (top === null || value > top.value || (value === top.value && service < top.service)) {
      top = { service, value };
    }
  }

  return {
    kind: "spend",
    text: top
      ? `${latest} spend: ${formatUsd(total)}, led by ${top.service} (${formatUsd(top.value)}).`
      : `${latest} spend: ${formatUsd(total)}.`,
  };
}

function trafficLine(rows: CleanRow[], latest: string): BriefLine {
  const priorDates: string[] = [];
  for (let i = 7; i >= 1; i--) priorDates.push(addDays(latest, -i));

  const totalOn = (date: string): number =>
    sumBy(
      rows.filter((row) => row.date === date),
      (row) => row.requests
    );

  const latestTotal = totalOn(latest);
  const baseline = median(priorDates.map(totalOn));
  const pct = baseline > 0 ? ((latestTotal - baseline) / baseline) * 100 : null;

  // Per-service move vs its prior 7-day median requests. Services with a
  // zero baseline are skipped (relative change is undefined).
  const services = [...new Set(rows.map((row) => row.service))];
  const moves: Array<{ service: ServiceName; rel: number; absDelta: number }> = [];
  for (const service of services) {
    const serviceRows = rows.filter((row) => row.service === service);
    const priorMedian = median(
      priorDates.map((date) =>
        sumBy(
          serviceRows.filter((row) => row.date === date),
          (row) => row.requests
        )
      )
    );
    if (priorMedian <= 0) continue;
    const latestValue = sumBy(
      serviceRows.filter((row) => row.date === latest),
      (row) => row.requests
    );
    moves.push({
      service,
      rel: (latestValue - priorMedian) / priorMedian,
      absDelta: Math.abs(latestValue - priorMedian),
    });
  }

  // Largest relative decrease first; if nothing decreased, largest increase.
  const decreases = moves.filter((move) => move.rel < 0);
  const pool = decreases.length > 0 ? decreases : moves.filter((move) => move.rel > 0);
  pool.sort((a, b) =>
    decreases.length > 0
      ? a.rel - b.rel || b.absDelta - a.absDelta || compareNames(a.service, b.service)
      : b.rel - a.rel || b.absDelta - a.absDelta || compareNames(a.service, b.service)
  );
  const worst = pool.length > 0 ? pool[0] : null;

  let text = `${latest} traffic: ${latestTotal} requests`;
  if (pct !== null) {
    text += ` (${pct >= 0 ? "+" : ""}${pct.toFixed(1)}% vs the prior 7-day median)`;
  }
  if (worst) {
    text += `; ${worst.service} ${worst.rel < 0 ? "fell" : "rose"} ${Math.abs(
      worst.rel * 100
    ).toFixed(1)}%`;
  }
  text += ".";

  return { kind: "traffic", text };
}

export function buildBrief(rows: CleanRow[]): BriefLine[] {
  if (rows.length === 0) return [];

  // "Latest day" = max date in the data.
  let latest = rows[0].date;
  for (const row of rows) {
    if (row.date > latest) latest = row.date;
  }

  const lines: BriefLine[] = [];
  const alert = alertLine(rows, latest);
  if (alert) lines.push(alert);
  lines.push(spendLine(rows, latest));
  lines.push(trafficLine(rows, latest));
  return lines.slice(0, 3);
}
