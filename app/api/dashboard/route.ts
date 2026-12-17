import { NextResponse } from "next/server";
import { loadUsage, type UsageData } from "@/lib/data-source";
import { buildDashboard } from "@/lib/aggregate";
import {
  CANONICAL_SERVICES,
  type ApiError,
  type ErrorCode,
  type ServiceName,
} from "@/lib/types";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// Loaded and cleaned once per process in production. In dev and tests it is
// re-read per request, so edits to the data file apply without a restart.
// Lazy loading keeps a missing file a 500 response instead of an import crash.
let cache: UsageData | null = null;

function getData(): UsageData {
  if (process.env.NODE_ENV !== "production") return loadUsage();
  if (cache === null) cache = loadUsage();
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
  let data: UsageData;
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
