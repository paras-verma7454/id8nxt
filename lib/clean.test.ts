import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cleanUsage } from "./clean";
import type { CleanRow, DataNote, NoteType } from "./types";

function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    date: "2026-10-01",
    service: "auth-api",
    region: "ap-south-1",
    requests: 1000,
    errors: 10,
    p95_ms: 100,
    cost_usd: 10,
    ...overrides,
  };
}

function noteOf(notes: DataNote[], type: NoteType): DataNote | undefined {
  return notes.find((note) => note.type === type);
}

function expectUniqueKeys(rows: CleanRow[]): void {
  const keys = rows.map((r) => `${r.date}|${r.service}`);
  expect(new Set(keys).size).toBe(keys.length);
}

function readRealData(): unknown {
  const path = fileURLToPath(new URL("../data/service-usage.json", import.meta.url));
  return JSON.parse(readFileSync(path, "utf8"));
}

describe("cleanUsage", () => {
  it("collapses exact duplicates (after lowercasing) and aggregates the duplicate note", () => {
    const base = row({
      date: "2026-10-12",
      service: "payments-api",
      requests: 92895,
      errors: 280,
      p95_ms: 167,
      cost_usd: 92.04,
    });
    const { rows, notes } = cleanUsage([
      row({ date: "2026-10-01", service: "auth-api" }),
      base,
      { ...base },
      { ...base, service: "Payments-API" },
    ]);

    expect(rows).toHaveLength(2);
    const duplicate = noteOf(notes, "duplicate");
    expect(duplicate).toBeDefined();
    expect(duplicate!.count).toBe(2);
    expect(duplicate!.dates).toEqual(["2026-10-12"]);
  });

  it("reassigns a mislabeled row to the service missing that day", () => {
    const days = ["2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04"];
    const collisionDate = "2026-10-05";
    const input: Record<string, unknown>[] = [];
    for (const date of days) {
      input.push(row({ date, service: "auth-api", requests: 500, p95_ms: 100 }));
      input.push(row({ date, service: "payments-api", requests: 1000, p95_ms: 200 }));
      input.push(row({ date, service: "web-gateway", requests: 5000, p95_ms: 50 }));
    }
    input.push(row({ date: collisionDate, service: "auth-api", requests: 500 }));
    input.push(row({ date: collisionDate, service: "payments-api", requests: 1000 }));
    // Mislabeled: carries web-gateway's profile but is tagged payments-api.
    input.push(
      row({ date: collisionDate, service: "Payments-API", requests: 5000, p95_ms: 50 }),
    );

    const { rows, notes } = cleanUsage(input);

    expect(rows).toHaveLength(15);
    expectUniqueKeys(rows);
    const moved = rows.find(
      (r) => r.date === collisionDate && r.service === "web-gateway",
    );
    expect(moved).toBeDefined();
    expect(moved!.requests).toBe(5000);
    // The genuine payments-api row stays put.
    expect(
      rows.find((r) => r.date === collisionDate && r.service === "payments-api")!.requests,
    ).toBe(1000);

    const reassigned = noteOf(notes, "reassigned");
    expect(reassigned).toBeDefined();
    expect(reassigned!.count).toBe(1);
    expect(reassigned!.dates).toEqual([collisionDate]);
  });

  it("drops a losing collision row when the best candidate has no clear margin", () => {
    const days = ["2026-10-01", "2026-10-02", "2026-10-03"];
    const collisionDate = "2026-10-10";
    const input: Record<string, unknown>[] = [];
    for (const date of days) {
      input.push(row({ date, service: "ledger", requests: 1000, p95_ms: 100 }));
      input.push(row({ date, service: "reports", requests: 1050, p95_ms: 100 }));
    }
    input.push(row({ date: "2026-10-01", service: "auth-api", requests: 500 }));
    // Two rows collide for auth-api on the same day; the loser is equidistant
    // (within 0.1) from ledger (d = 0) and reports (d ~= 0.049).
    input.push(
      row({ date: collisionDate, service: "auth-api", requests: 1000, cost_usd: 1 }),
    );
    input.push(
      row({ date: collisionDate, service: "auth-api", requests: 1000, cost_usd: 2 }),
    );

    const { rows, notes } = cleanUsage(input);

    expectUniqueKeys(rows);
    const dropped = noteOf(notes, "dropped_collision");
    expect(dropped).toBeDefined();
    expect(dropped!.count).toBe(1);
    expect(dropped!.dates).toEqual([collisionDate]);
    expect(noteOf(notes, "reassigned")).toBeUndefined();
    expect(rows.filter((r) => r.date === collisionDate)).toHaveLength(1);
  });

  it("keeps null p95 and negative cost rows, with notes", () => {
    const { rows, notes } = cleanUsage([
      row({
        date: "2026-10-05",
        service: "media-resize",
        region: "us-east-1",
        requests: 56975,
        p95_ms: null,
        cost_usd: 76.88,
      }),
      row({
        date: "2026-10-09",
        service: "search",
        region: "ap-southeast-1",
        cost_usd: -130.28,
      }),
    ]);

    expect(rows).toHaveLength(2);
    const noLatency = rows.find((r) => r.service === "media-resize")!;
    expect(noLatency.p95Ms).toBeNull();
    expect(noLatency.requests).toBe(56975);
    expect(noLatency.costUsd).toBe(76.88);

    const negative = rows.find((r) => r.service === "search")!;
    expect(negative.costUsd).toBe(-130.28);

    const nullP95 = noteOf(notes, "null_p95");
    expect(nullP95).toBeDefined();
    expect(nullP95!.count).toBe(1);
    expect(nullP95!.dates).toEqual(["2026-10-05"]);

    const negativeCost = noteOf(notes, "negative_cost");
    expect(negativeCost).toBeDefined();
    expect(negativeCost!.count).toBe(1);
    expect(negativeCost!.dates).toEqual(["2026-10-09"]);
  });

  it("drops invalid records and aggregates an invalid_record note", () => {
    const { rows, notes } = cleanUsage([
      row(),
      row({ requests: -1 }),
      row({ date: "2026-02-30" }), // not a real date
      row({ date: "2025-12-31" }), // outside the accepted range
      row({ service: "unknown-service" }),
      row({ service: "" }),
      row({ p95_ms: 600001 }),
      row({ cost_usd: 1_000_001 }),
      row({ errors: 1.5 }),
      null,
      "not a record",
    ]);

    expect(rows).toHaveLength(1);
    const invalid = noteOf(notes, "invalid_record");
    expect(invalid).toBeDefined();
    expect(invalid!.count).toBe(10);
    // Only valid ISO dates are listed; bad dates are omitted.
    expect(invalid!.dates).toEqual(["2026-10-01"]);
  });

  it("sorts rows by date", () => {
    const { rows } = cleanUsage([
      row({ date: "2026-10-03" }),
      row({ date: "2026-10-01" }),
      row({ date: "2026-10-02" }),
    ]);
    expect(rows.map((r) => r.date)).toEqual([
      "2026-10-01",
      "2026-10-02",
      "2026-10-03",
    ]);
  });

  it("cleans the real data file: 240 rows and the 2026-10-19 reassignment", () => {
    const { rows, notes } = cleanUsage(readRealData());

    expect(rows).toHaveLength(240);
    expectUniqueKeys(rows);

    const reassigned = noteOf(notes, "reassigned");
    expect(reassigned).toBeDefined();
    expect(reassigned!.count).toBe(1);
    expect(reassigned!.dates).toContain("2026-10-19");

    // The mislabeled row carried web-gateway's profile; web-gateway now has it.
    const gateway = rows.find(
      (r) => r.date === "2026-10-19" && r.service === "web-gateway",
    );
    expect(gateway).toBeDefined();
    expect(gateway!.requests).toBe(588035);

    const duplicate = noteOf(notes, "duplicate");
    expect(duplicate!.count).toBe(1);
    expect(duplicate!.dates).toEqual(["2026-10-12"]);

    const nullP95 = noteOf(notes, "null_p95");
    expect(nullP95!.count).toBe(2);
    expect(nullP95!.dates).toEqual(["2026-10-05", "2026-10-15"]);

    const negativeCost = noteOf(notes, "negative_cost");
    expect(negativeCost!.count).toBe(1);
    expect(negativeCost!.dates).toEqual(["2026-10-09"]);

    expect(noteOf(notes, "dropped_collision")).toBeUndefined();
    expect(noteOf(notes, "invalid_record")).toBeUndefined();
  });
});
