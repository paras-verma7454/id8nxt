import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/dashboard/route";
import { parseUsage } from "@/lib/data-source";
import type { ApiError, DashboardResponse } from "@/lib/types";

const BASE = "http://localhost/api/dashboard";

function request(query: string): Request {
  return new Request(`${BASE}${query}`);
}

async function body<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

describe("GET /api/dashboard", () => {
  it("rejects malformed dates with 400 BAD_REQUEST", async () => {
    const response = await GET(request("?from=oops"));
    expect(response.status).toBe(400);
    const payload = await body<ApiError>(response);
    expect(payload.error.code).toBe("BAD_REQUEST");
  });

  it("rejects from after to", async () => {
    const response = await GET(request("?from=2026-10-20&to=2026-10-10"));
    expect(response.status).toBe(400);
    const payload = await body<ApiError>(response);
    expect(payload.error.code).toBe("BAD_REQUEST");
  });

  it("rejects unknown services with 400 SERVICE_NOT_FOUND", async () => {
    const response = await GET(request("?service=nope"));
    expect(response.status).toBe(400);
    const payload = await body<ApiError>(response);
    expect(payload.error.code).toBe("SERVICE_NOT_FOUND");
  });

  it("clamps out-of-bounds ranges to the data", async () => {
    const response = await GET(request("?from=2026-01-01&to=2026-12-31"));
    expect(response.status).toBe(200);
    const payload = await body<DashboardResponse>(response);
    expect(payload.window).toEqual({ from: "2026-10-01", to: "2026-10-30", days: 30 });
  });

  it("filters the payload down to a single service", async () => {
    const response = await GET(request("?service=SEARCH"));
    expect(response.status).toBe(200);
    const payload = await body<DashboardResponse>(response);
    expect(payload.services).toHaveLength(1);
    expect(payload.services[0].name).toBe("search");
    expect(payload.series.length).toBe(payload.window.days);
  });
});

describe("parseUsage", () => {
  it("rejects a corrupt (non-array) data file", () => {
    expect(() => parseUsage({})).toThrow(/array/i);
    expect(() => parseUsage(null)).toThrow(/array/i);
    expect(() => parseUsage("nope")).toThrow(/array/i);
  });

  it("cleans records from an array", () => {
    const { rows, notes } = parseUsage([
      {
        date: "2026-10-01",
        service: "auth-api",
        region: "ap-south-1",
        requests: 10,
        errors: 1,
        p95_ms: 50,
        cost_usd: 1,
      },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].service).toBe("auth-api");
    expect(notes).toEqual([]);
  });
});
