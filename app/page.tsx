"use client";

import { useEffect, useRef, useState } from "react";
import type { ApiError, DashboardResponse, ServiceName } from "@/lib/types";
import { Controls, type RangeDays } from "@/components/Controls";
import { KpiRow } from "@/components/KpiRow";
import { MorningBrief } from "@/components/MorningBrief";
import { NotesChip } from "@/components/NotesChip";
import { ServiceTable } from "@/components/ServiceTable";
import { TrendCharts } from "@/components/TrendCharts";
import { shiftIsoDate } from "@/components/format";

const DEFAULT_RANGE: RangeDays = 14;

function isDashboardResponse(value: unknown): value is DashboardResponse {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  const window = record.window as Record<string, unknown> | undefined;
  return (
    !!window &&
    typeof window.from === "string" &&
    typeof window.to === "string" &&
    typeof window.days === "number" &&
    typeof record.kpis === "object" &&
    record.kpis !== null &&
    Array.isArray(record.brief) &&
    Array.isArray(record.services) &&
    Array.isArray(record.series) &&
    Array.isArray(record.notes)
  );
}

function LoadingSkeleton() {
  return (
    <div className="skeleton-stack" role="status" aria-live="polite">
      <span className="sr-only">Loading dashboard</span>
      <div className="card skeleton skeleton-brief" aria-hidden="true" />
      <div className="skeleton-row" aria-hidden="true">
        <div className="card skeleton skeleton-kpi" />
        <div className="card skeleton skeleton-kpi" />
        <div className="card skeleton skeleton-kpi" />
      </div>
      <div className="card skeleton skeleton-charts" aria-hidden="true" />
    </div>
  );
}

export default function Page() {
  const [service, setService] = useState<ServiceName | "">("");
  const [rangeDays, setRangeDays] = useState<RangeDays>(DEFAULT_RANGE);
  const latestToRef = useRef<string | null>(null);
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();

    if (service) params.set("service", service);
    const latestTo = latestToRef.current;
    if (latestTo) {
      params.set("from", shiftIsoDate(latestTo, -(rangeDays - 1)));
      params.set("to", latestTo);
    }
    const query = params.toString();

    setLoading(true);
    setError(null);

    fetch(`/api/dashboard${query ? `?${query}` : ""}`, {
      cache: "no-store",
      signal: controller.signal,
      headers: { Accept: "application/json" },
    })
      .then(async (response) => {
        const body: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          const apiError = body as ApiError | null;
          throw new Error(apiError?.error?.message ?? `The dashboard API returned ${response.status}.`);
        }
        if (!isDashboardResponse(body)) {
          throw new Error("The dashboard API returned an unexpected response.");
        }
        return body;
      })
      .then((dashboard) => {
        latestToRef.current = dashboard.window.to;
        setData(dashboard);
        setLoading(false);
        // A preset picked before the first response had no dates to send; refetch it now.
        if (latestTo === null && dashboard.window.days !== rangeDays) {
          setRetryToken((token) => token + 1);
        }
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setData(null);
        setError(cause instanceof Error ? cause.message : "Something went wrong while loading the dashboard.");
        setLoading(false);
      });

    return () => controller.abort();
  }, [service, rangeDays, retryToken]);

  const empty = data
    ? data.services.length === 0 || data.services.every((service) => service.requests === 0)
    : false;

  const controls = (
    <Controls
      service={service}
      rangeDays={rangeDays}
      onServiceChange={setService}
      onRangeChange={setRangeDays}
    />
  );

  return (
    <main className="shell">
      <header className="page-header">
        <div className="page-heading">
          <p className="eyebrow">Operations</p>
          <h1>Ops morning dashboard</h1>
          <p className="header-sub">Service health, latency and spend for the selected window.</p>
        </div>
        {data && data.notes.length > 0 && <NotesChip notes={data.notes} />}
      </header>

      {loading && data && (
        <p className="updating" role="status">
          Updating…
        </p>
      )}

      {error ? (
        <section className="error-card card" role="alert">
          <h2>Couldn&apos;t load the dashboard</h2>
          <p className="error-message">{error}</p>
          <button type="button" className="button" onClick={() => setRetryToken((token) => token + 1)}>
            Try again
          </button>
        </section>
      ) : loading && !data ? (
        <LoadingSkeleton />
      ) : data ? (
        <div className="dashboard" aria-busy={loading}>
          <MorningBrief lines={data.brief} />
          {empty ? (
            <>
              <section className="empty-card card">
                <h2>No data for this filter</h2>
                <p className="muted">Try a different service or a wider time range.</p>
              </section>
              {controls}
            </>
          ) : (
            <>
              <KpiRow kpis={data.kpis} />
              <TrendCharts series={data.series} />
              {controls}
              <ServiceTable
                services={data.services}
                windowRange={data.window}
                onSelectService={setService}
              />
            </>
          )}
        </div>
      ) : null}
    </main>
  );
}
