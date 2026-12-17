import { readFileSync } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { cleanUsage } from "@/lib/clean";
import { buildDashboard } from "@/lib/aggregate";
import {
  CANONICAL_SERVICES,
  type ApiError,
  type CleanRow,
  type DataNote,
  type ErrorCode,
  type ServiceName,
} from "@/lib/types";

const DATA_PATH = path.join(process.cwd(), "data", "service-usage.json");
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

interface CachedData {
  rows: CleanRow[];
  notes: DataNote[];
}

// The file is loaded and cleaned once per process, lazily so a missing or
// corrupt file becomes a 500 response instead of an import-time crash.
let cache: CachedData | null = null;

function loadData(): CachedData {
  const raw: unknown = JSON.parse(readFileSync(DATA_PATH, "utf8"));
  if (!Array.isArray(raw)) {
    // cleanUsage treats non-arrays as empty; a corrupt file must be a 500.
    throw new Error("service-usage.json must contain an array of records");
  }
  return cleanUsage(raw);
}

function getData(): CachedData {
  if (cache === null) cache = loadData();
  return cache;
}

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

function isIsoDate(value: string): boolean {
  return DATE_PATTERN.test(value) && isRealDate(value);
}

function errorResponse(code: ErrorCode, message: string, status: number): NextResponse<ApiError> {
  const body: ApiError = { error: { code, message } };
  return NextResponse.json(body, { status });
}

function clamp(value: string, min: string, max: string): string {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export async function GET(request: Request): Promise<Response> {
  let data: CachedData;
  try {
    data = getData();
  } catch {
    return errorResponse("INTERNAL", "Failed to load usage data.", 500);
  }

  const { rows, notes } = data;
  if (rows.length === 0) {
    return errorResponse("INTERNAL", "No valid usage records.", 500);
  }

  const params = new URL(request.url).searchParams;

  let service: ServiceName | null = null;
  const rawService = params.get("service");
  if (rawService !== null && rawService !== "") {
    const normalized = rawService.toLowerCase();
    if (!(CANONICAL_SERVICES as readonly string[]).includes(normalized)) {
      return errorResponse("SERVICE_NOT_FOUND", `Unknown service '${rawService}'.`, 400);
    }
    service = normalized as ServiceName;
  }

  const fromParam = params.get("from");
  const toParam = params.get("to");
  for (const [name, value] of [
    ["from", fromParam],
    ["to", toParam],
  ] as const) {
    if (value !== null && !isIsoDate(value)) {
      return errorResponse("BAD_REQUEST", `${name} must be a valid YYYY-MM-DD date.`, 400);
    }
  }

  // Rows are sorted by date, so the first and last carry the bounds.
  const min = rows[0].date;
  const max = rows[rows.length - 1].date;
  const from = clamp(fromParam ?? min, min, max);
  const to = clamp(toParam ?? max, min, max);
  if (from > to) {
    return errorResponse("BAD_REQUEST", "from must be on or before to.", 400);
  }

  return NextResponse.json(buildDashboard(rows, notes, { service, from, to }));
}
