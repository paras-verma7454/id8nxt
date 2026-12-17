import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/dashboard/route";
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
