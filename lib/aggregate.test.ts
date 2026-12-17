// Aggregation and morning-brief tests. Fixtures are crafted CleanRows
// inline on purpose: this file must not depend on lib/clean.ts.

import { describe, expect, it } from "vitest";
import type { CleanRow, ServiceName } from "./types";
import { buildDashboard } from "./aggregate";
import { buildBrief } from "./brief";

const DAY_MS = 86_400_000;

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

// Offset day from the fixed fixture start (2026-03-01).
function day(offset: number): string {
  return addDays("2026-03-01", offset);
}

function makeRow(overrides: Partial<CleanRow> & Pick<CleanRow, "date" | "service">): CleanRow {
  return {
    region: "ap-south-1",
    requests: 100,
    errors: 0,
    p95Ms: 100,
    costUsd: 1,
    ...overrides,
  };
}

// 30 days for one service: the first 23 days are the baseline, the last 7
// are "recent" (the brief's 7-vs-23 split).
function briefRows(
  service: ServiceName,
  options: { baselineErrors: number; recentErrors: number; requests?: number }
): CleanRow[] {
  const rows: CleanRow[] = [];
  for (let i = 0; i < 30; i++) {
    const recent = i >= 23;
    rows.push(
      makeRow({
        date: day(i),
        service,
        requests: options.requests ?? 100,
        errors: recent ? options.recentErrors : options.baselineErrors,
        p95Ms: recent ? 400 : 100,
      })
    );
  }
  return rows;
}

describe("buildDashboard", () => {
  it("uses a weighted error rate, not the mean of daily rates", () => {
    const rows = [
      makeRow({ date: day(0), service: "auth-api", requests: 1000, errors: 10 }),
      makeRow({ date: day(1), service: "auth-api", requests: 10, errors: 5 }),
    ];

    const response = buildDashboard(rows, [], { service: null, from: day(0), to: day(1) });

    // 15 / 1010, not (1% + 50%) / 2.
    expect(response.kpis.errorRate.value).toBeCloseTo(15 / 1010, 10);
    expect(response.kpis.errorRate.value).not.toBeCloseTo((0.01 + 0.5) / 2, 5);
    expect(response.kpis.errorRate.errors).toBe(15);
    expect(response.series[0].errorRate).toBeCloseTo(0.01, 10);
    expect(response.series[1].errorRate).toBeCloseTo(0.5, 10);
  });

  it("reports error-rate deltas in percentage points and nulls deltas outside the data", () => {
    const rows = [
      makeRow({ date: day(0), service: "ledger", requests: 100, errors: 0, p95Ms: 100, costUsd: 1 }),
      makeRow({ date: day(1), service: "ledger", requests: 100, errors: 0, p95Ms: 100, costUsd: 1 }),
      makeRow({
        date: day(2),
        service: "ledger",
        requests: 150,
        errors: 15,
        p95Ms: 150,
        costUsd: 2,
      }),
      makeRow({
        date: day(3),
        service: "ledger",
        requests: 150,
        errors: 15,
        p95Ms: 150,
        costUsd: 2,
      }),
    ];

    const inside = buildDashboard(rows, [], { service: null, from: day(2), to: day(3) });
    // Previous window is day(0)..day(1): rate 0% -> 10%, i.e. +10 points.
    expect(inside.kpis.errorRate.deltaPp).toBeCloseTo(10, 10);
    expect(inside.kpis.requests.deltaPct).toBeCloseTo(50, 10);
    expect(inside.kpis.spend.deltaPct).toBeCloseTo(100, 10);
    expect(inside.kpis.slowestResponse.deltaPct).toBeCloseTo(50, 10);

    const outside = buildDashboard(rows, [], { service: null, from: day(0), to: day(1) });
    expect(outside.kpis.errorRate.deltaPp).toBeNull();
    expect(outside.kpis.requests.deltaPct).toBeNull();
    expect(outside.kpis.spend.deltaPct).toBeNull();
    expect(outside.kpis.slowestResponse.deltaPct).toBeNull();
  });

  it("returns zeros and a zero-filled series for an empty window", () => {
    const rows = [makeRow({ date: day(0), service: "auth-api" })];

    const response = buildDashboard(rows, [], { service: null, from: day(5), to: day(6) });

    expect(response.window.days).toBe(2);
    expect(response.kpis.requests.value).toBe(0);
    expect(response.kpis.errorRate.value).toBe(0);
    expect(response.kpis.spend.value).toBe(0);
    expect(response.kpis.slowestResponse.valueMs).toBeNull();
    expect(response.kpis.slowestResponse.worst).toBeNull();
    expect(response.kpis.spend.top).toBeNull();
    // The series contract holds for every day in the window, zero-filled.
    expect(response.series).toHaveLength(response.window.days);
    expect(
      response.series.every((point) => point.requests === 0 && point.errors === 0 && point.spend === 0)
    ).toBe(true);
  });

  it("breaks slowest-response ties by error rate, then by name", () => {
    const rows = [
      makeRow({ date: day(0), service: "auth-api", p95Ms: 500, requests: 100, errors: 10 }),
      makeRow({ date: day(0), service: "ledger", p95Ms: 500, requests: 100, errors: 1 }),
      makeRow({ date: day(1), service: "web-gateway", p95Ms: 500, requests: 100, errors: 1 }),
    ];
    const response = buildDashboard(rows, [], { service: null, from: day(0), to: day(1) });
    expect(response.kpis.slowestResponse.worst).toEqual({
      service: "auth-api",
      valueMs: 500,
    });

    const evenRate = [
      makeRow({ date: day(0), service: "web-gateway", p95Ms: 500, errors: 1 }),
      makeRow({ date: day(0), service: "ledger", p95Ms: 500, errors: 1 }),
    ];
    const tie = buildDashboard(evenRate, [], { service: null, from: day(0), to: day(0) });
    expect(tie.kpis.slowestResponse.worst?.service).toBe("ledger");
  });

  it("breaks spend ties by service name", () => {
    const rows = [
      makeRow({ date: day(0), service: "ledger", costUsd: 5 }),
      makeRow({ date: day(0), service: "auth-api", costUsd: 5 }),
    ];
    const response = buildDashboard(rows, [], { service: null, from: day(0), to: day(0) });
    expect(response.kpis.spend.top).toEqual({ service: "auth-api", value: 5 });
  });

  it("respects the service filter and builds per-day sparks", () => {
    const rows = [
      makeRow({ date: day(0), service: "auth-api", requests: 10 }),
      makeRow({ date: day(1), service: "auth-api", requests: 20 }),
      makeRow({ date: day(0), service: "ledger", requests: 5 }),
    ];

    const response = buildDashboard(rows, [], {
      service: "auth-api",
      from: day(0),
      to: day(2),
    });

    expect(response.services).toHaveLength(1);
    expect(response.services[0]).toMatchObject({
      name: "auth-api",
      requests: 30,
      spark: [10, 20, 0],
    });
    expect(response.series.map((point) => point.requests)).toEqual([10, 20, 0]);
    expect(response.kpis.requests.value).toBe(30);
  });
});

describe("buildBrief", () => {
  it("fires for a worsening service and not for a stable one", () => {
    const rows = [
      ...briefRows("payments-api", { baselineErrors: 1, recentErrors: 10 }),
      ...briefRows("ledger", { baselineErrors: 1, recentErrors: 1 }),
    ];

    const alert = buildBrief(rows).find((line) => line.kind === "alert");
    expect(alert?.text).toContain("payments-api");
    expect(alert?.hint).toBe(
      "check recent deploys and error logs for payments-api in ap-south-1"
    );

    const stableOnly = buildBrief(briefRows("ledger", { baselineErrors: 1, recentErrors: 1 }));
    expect(stableOnly.some((line) => line.kind === "alert")).toBe(false);
  });

  it("does not alert when the baseline is zero", () => {
    const rows = briefRows("search", { baselineErrors: 0, recentErrors: 7 });
    const alert = buildBrief(rows).find((line) => line.kind === "alert");
    expect(alert).toBeUndefined();
  });

  it("ranks alerts by ratio desc, then recent errors desc, then name", () => {
    // All three ratios are exactly 2 (binary-exact fractions with 128 req/day).
    const rows = [
      ...briefRows("auth-api", { baselineErrors: 1, recentErrors: 2, requests: 128 }),
      ...briefRows("ledger", { baselineErrors: 2, recentErrors: 4, requests: 128 }),
      ...briefRows("search", { baselineErrors: 2, recentErrors: 4, requests: 128 }),
    ];

    const alert = buildBrief(rows).find((line) => line.kind === "alert");
    // ledger and search tie on errors; name picks ledger over search.
    expect(alert?.text.startsWith("ledger ")).toBe(true);
  });

  it("uses the name as the final tie-break", () => {
    const rows = [
      ...briefRows("web-gateway", { baselineErrors: 2, recentErrors: 4, requests: 128 }),
      ...briefRows("ledger", { baselineErrors: 2, recentErrors: 4, requests: 128 }),
    ];
    const alert = buildBrief(rows).find((line) => line.kind === "alert");
    expect(alert?.text.startsWith("ledger ")).toBe(true);
  });

  it("picks the largest relative decrease for the traffic line", () => {
    const rows: CleanRow[] = [];
    for (let i = 0; i < 8; i++) {
      const date = day(i);
      const latest = i === 7;
      rows.push(makeRow({ date, service: "auth-api", requests: latest ? 90 : 100 }));
      rows.push(makeRow({ date, service: "web-gateway", requests: latest ? 40 : 100 }));
    }

    const traffic = buildBrief(rows).find((line) => line.kind === "traffic");
    // web-gateway is down 60%, auth-api only 10%.
    expect(traffic?.text).toContain("web-gateway");
    expect(traffic?.text).toContain("60.0%");
  });

  it("falls back to the largest increase when nothing decreased", () => {
    const rows: CleanRow[] = [];
    for (let i = 0; i < 8; i++) {
      const date = day(i);
      const latest = i === 7;
      rows.push(makeRow({ date, service: "auth-api", requests: latest ? 130 : 100 }));
      rows.push(makeRow({ date, service: "web-gateway", requests: latest ? 150 : 100 }));
    }

    const traffic = buildBrief(rows).find((line) => line.kind === "traffic");
    expect(traffic?.text).toContain("web-gateway");
    expect(traffic?.text).toContain("50.0%");
  });

  it("caps itself at three lines, never says p95, and handles empty rows", () => {
    const rows = [
      ...briefRows("payments-api", { baselineErrors: 1, recentErrors: 10 }),
      ...briefRows("ledger", { baselineErrors: 1, recentErrors: 1 }),
    ];

    const lines = buildBrief(rows);
    expect(lines.length).toBeLessThanOrEqual(3);
    for (const line of lines) {
      expect(line.text.toLowerCase()).not.toContain("p95");
      if (line.hint) expect(line.hint.toLowerCase()).not.toContain("p95");
    }

    expect(buildBrief([])).toEqual([]);
  });
});
