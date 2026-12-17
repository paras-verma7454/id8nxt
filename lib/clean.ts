// Cleaning pipeline for the raw service-usage feed:
// validate -> normalize -> de-duplicate -> resolve (date, service) collisions -> sort,
// recording every adjustment as a note aggregated by type.
//
// Interpretation notes:
// - Medians are taken from the post-dedup snapshot of the data (leave-one-out by date
//   for the collision's own service), so the result does not depend on processing order.
// - A reassigned row keeps its raw region; only the service label changes.
// - Non-array input yields no rows and no notes; the API layer is responsible for
//   treating a corrupt file as a 500.

import {
  CANONICAL_SERVICES,
  type CleanRow,
  type DataNote,
  type NoteType,
  type ServiceName,
} from "./types";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MIN_DATE = "2026-01-01";
const MAX_DATE = "2030-12-31";
const MAX_COUNT = 1e9;
const MAX_P95_MS = 600000;
const MAX_COST_USD = 1e6;
const CLEAR_MARGIN = 0.1;
const EPSILON = 1e-12;

const CANONICAL = new Set<string>(CANONICAL_SERVICES);

const NOTE_ORDER: NoteType[] = [
  "invalid_record",
  "duplicate",
  "reassigned",
  "dropped_collision",
  "null_p95",
  "negative_cost",
];

interface NoteEvent {
  type: NoteType;
  date?: string;
}

// ---------------------------------------------------------------------------
// Validation (SPEC section 8)
// ---------------------------------------------------------------------------

function isRealDate(value: string): boolean {
  const [year, month, day] = value.split("-").map(Number);
  const utc = Date.UTC(year, month - 1, day);
  const parsed = new Date(utc);
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function isValidDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    DATE_PATTERN.test(value) &&
    value >= MIN_DATE &&
    value <= MAX_DATE &&
    isRealDate(value)
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isCount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_COUNT
  );
}

function isP95(value: unknown): value is number | null {
  return (
    value === null ||
    (typeof value === "number" &&
      Number.isFinite(value) &&
      value >= 0 &&
      value <= MAX_P95_MS)
  );
}

function isCost(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= -MAX_COST_USD &&
    value <= MAX_COST_USD
  );
}

/** Returns a normalized row, or null when the record is invalid. */
function parseRecord(value: unknown): CleanRow | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (!isValidDate(record.date)) return null;
  if (!isNonEmptyString(record.service)) return null;
  if (!isNonEmptyString(record.region)) return null;
  if (!isCount(record.requests)) return null;
  if (!isCount(record.errors)) return null;
  // Cross-field sanity: a service cannot fail more requests than it served.
  if (record.errors > record.requests) return null;
  if (!isP95(record.p95_ms)) return null;
  if (!isCost(record.cost_usd)) return null;

  const service = record.service.toLowerCase();
  if (!CANONICAL.has(service)) return null;

  return {
    date: record.date,
    service: service as ServiceName,
    region: record.region,
    requests: record.requests,
    errors: record.errors,
    p95Ms: record.p95_ms,
    costUsd: record.cost_usd,
  };
}

/** The raw date of an invalid record, only when it is a valid ISO date. */
function rawDateOf(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  const date = (value as Record<string, unknown>).date;
  return isValidDate(date) ? date : undefined;
}

// ---------------------------------------------------------------------------
// Math helpers
// ---------------------------------------------------------------------------

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle];
  return (sorted[middle - 1] + sorted[middle]) / 2;
}

/** |ln(requests / reference)|, with sane limits for zero references. */
function logDistance(requests: number, reference: number | null): number {
  if (reference === null) return Number.POSITIVE_INFINITY;
  if (reference === 0) return requests === 0 ? 0 : Number.POSITIVE_INFINITY;
  if (requests === 0) return Number.POSITIVE_INFINITY;
  return Math.abs(Math.log(requests / reference));
}

/** Most common region for a service; keeps a reassigned row attributable. */
function modalRegion(records: CleanRow[], service: ServiceName): string | null {
  const counts = new Map<string, number>();
  for (const row of records) {
    if (row.service !== service) continue;
    counts.set(row.region, (counts.get(row.region) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [region, count] of counts) {
    if (count > bestCount || (count === bestCount && best !== null && region < best)) {
      best = region;
      bestCount = count;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// De-duplication
// ---------------------------------------------------------------------------

function recordKey(row: CleanRow): string {
  return JSON.stringify([
    row.date,
    row.service,
    row.region,
    row.requests,
    row.errors,
    row.p95Ms,
    row.costUsd,
  ]);
}

// ---------------------------------------------------------------------------
// (date, service) collision resolution
// ---------------------------------------------------------------------------

interface CollisionOutcome {
  rows: CleanRow[];
  reassigned: CleanRow[];
  dropped: CleanRow[];
}

function resolveCollisions(records: CleanRow[]): CollisionOutcome {
  const requestsByService = new Map<ServiceName, number[]>();
  const p95ByService = new Map<ServiceName, number[]>();
  for (const service of CANONICAL_SERVICES) {
    requestsByService.set(service, []);
    p95ByService.set(service, []);
  }
  for (const row of records) {
    requestsByService.get(row.service)!.push(row.requests);
    if (row.p95Ms !== null) p95ByService.get(row.service)!.push(row.p95Ms);
  }

  const groups = new Map<string, CleanRow[]>();
  for (const row of records) {
    const key = `${row.date}|${row.service}`;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }

  // Services that already have a row on each date; grows as rows are reassigned.
  const occupied = new Map<string, Set<ServiceName>>();
  for (const row of records) {
    let services = occupied.get(row.date);
    if (!services) {
      services = new Set();
      occupied.set(row.date, services);
    }
    services.add(row.service);
  }

  const kept: CleanRow[] = [];
  const reassigned: CleanRow[] = [];
  const dropped: CleanRow[] = [];

  for (const group of groups.values()) {
    if (group.length === 1) {
      kept.push(group[0]);
      continue;
    }

    const { date, service } = group[0];

    // Leave-one-out median: this service's requests outside the collision date.
    const reference = median(
      records
        .filter((row) => row.service === service && row.date !== date)
        .map((row) => row.requests),
    );

    // Keep the closest row; strict "<" keeps the earlier original index on ties.
    let winner = group[0];
    let winnerScore = logDistance(winner.requests, reference);
    for (let i = 1; i < group.length; i += 1) {
      const score = logDistance(group[i].requests, reference);
      if (score < winnerScore) {
        winner = group[i];
        winnerScore = score;
      }
    }
    kept.push(winner);

    for (const loser of group) {
      if (loser === winner) continue;
      const taken = occupied.get(date)!;
      const candidates: Array<{ service: ServiceName; distance: number }> = [];

      for (const candidate of CANONICAL_SERVICES) {
        if (taken.has(candidate)) continue;
        const candidateRequests = median(requestsByService.get(candidate) ?? []);
        const distance = logDistance(loser.requests, candidateRequests);
        if (!(distance <= Math.LN2)) continue;
        const candidateP95 = median(p95ByService.get(candidate) ?? []);
        if (loser.p95Ms !== null && candidateP95 !== null) {
          if (
            loser.p95Ms < 0.25 * candidateP95 ||
            loser.p95Ms > 4 * candidateP95
          ) {
            continue;
          }
        }
        candidates.push({ service: candidate, distance });
      }

      candidates.sort((a, b) => a.distance - b.distance);

      let target: ServiceName | null = null;
      if (candidates.length === 1) {
        target = candidates[0].service;
      } else if (
        candidates.length > 1 &&
        candidates[1].distance - candidates[0].distance >=
          CLEAR_MARGIN - EPSILON
      ) {
        target = candidates[0].service;
      }

      if (target === null) {
        dropped.push(loser);
      } else {
        const moved: CleanRow = {
          ...loser,
          service: target,
          region: modalRegion(records, target) ?? loser.region,
        };
        taken.add(target);
        reassigned.push(moved);
        kept.push(moved);
      }
    }
  }

  return { rows: kept, reassigned, dropped };
}

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

function noteMessage(type: NoteType, count: number): string {
  const noun = count === 1 ? "record" : "records";
  switch (type) {
    case "invalid_record":
      return `${count} ${noun} dropped as invalid.`;
    case "duplicate":
      return `${count} exact duplicate ${noun} removed.`;
    case "reassigned":
      return `${count} ${noun} reassigned to a different service.`;
    case "dropped_collision":
      return `${count} ${noun} dropped after a date/service collision.`;
    case "null_p95":
      return `${count} ${noun} kept with missing latency.`;
    case "negative_cost":
      return `${count} ${noun} kept with negative cost.`;
  }
}

function buildNotes(events: NoteEvent[]): DataNote[] {
  const aggregated = new Map<NoteType, { count: number; dates: Set<string> }>();
  for (const event of events) {
    let entry = aggregated.get(event.type);
    if (!entry) {
      entry = { count: 0, dates: new Set() };
      aggregated.set(event.type, entry);
    }
    entry.count += 1;
    if (event.date) entry.dates.add(event.date);
  }

  const notes: DataNote[] = [];
  for (const type of NOTE_ORDER) {
    const entry = aggregated.get(type);
    if (!entry) continue;
    notes.push({
      type,
      count: entry.count,
      dates: [...entry.dates].sort(),
      message: noteMessage(type, entry.count),
    });
  }
  return notes;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export function cleanUsage(raw: unknown): {
  rows: CleanRow[];
  notes: DataNote[];
} {
  const events: NoteEvent[] = [];
  const records: CleanRow[] = [];

  if (Array.isArray(raw)) {
    for (const item of raw) {
      const parsed = parseRecord(item);
      if (parsed) {
        records.push(parsed);
      } else {
        events.push({ type: "invalid_record", date: rawDateOf(item) });
      }
    }
  }

  // Exact duplicates are dropped before collision handling.
  const seen = new Set<string>();
  const deduped: CleanRow[] = [];
  for (const record of records) {
    const key = recordKey(record);
    if (seen.has(key)) {
      events.push({ type: "duplicate", date: record.date });
    } else {
      seen.add(key);
      deduped.push(record);
    }
  }

  const outcome = resolveCollisions(deduped);

  for (const row of outcome.reassigned) {
    events.push({ type: "reassigned", date: row.date });
  }
  for (const row of outcome.dropped) {
    events.push({ type: "dropped_collision", date: row.date });
  }
  for (const row of outcome.rows) {
    if (row.p95Ms === null) events.push({ type: "null_p95", date: row.date });
    if (row.costUsd < 0) events.push({ type: "negative_cost", date: row.date });
  }

  const rows = [...outcome.rows].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (a.service !== b.service) return a.service < b.service ? -1 : 1;
    return 0;
  });

  return { rows, notes: buildNotes(events) };
}
