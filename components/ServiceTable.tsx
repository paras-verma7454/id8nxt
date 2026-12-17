"use client";

import { useState } from "react";
import type { ServiceName, ServiceStat } from "@/lib/types";
import { formatDateRange, formatDuration, formatInt, formatMoney, formatPercent } from "./format";

type SortKey = "errorRate" | "p95Ms" | "spend";
type SortDirection = "asc" | "desc";

interface SortState {
  key: SortKey;
  direction: SortDirection;
}

const SORTABLE_COLUMNS: Array<{ key: SortKey; label: string }> = [
  { key: "errorRate", label: "Error rate" },
  { key: "p95Ms", label: "Slowest response" },
  { key: "spend", label: "Spend" },
];

function compare(a: ServiceStat, b: ServiceStat, sort: SortState): number {
  const sign = sort.direction === "asc" ? 1 : -1;
  if (sort.key === "p95Ms") {
    // Services without a response time always sink to the bottom.
    if (a.p95Ms === null && b.p95Ms === null) return a.name.localeCompare(b.name);
    if (a.p95Ms === null) return 1;
    if (b.p95Ms === null) return -1;
    return (a.p95Ms - b.p95Ms) * sign || a.name.localeCompare(b.name);
  }
  const left = sort.key === "errorRate" ? a.errorRate : a.spend;
  const right = sort.key === "errorRate" ? b.errorRate : b.spend;
  return (left - right) * sign || a.name.localeCompare(b.name);
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const width = 120;
  const height = 26;
  const pad = 2;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const x = (index: number) => pad + (index * (width - pad * 2)) / (values.length - 1);
  const y = (value: number) =>
    max === min ? height / 2 : height - pad - ((value - min) / span) * (height - pad * 2);
  const path = values
    .map((value, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(value).toFixed(1)}`)
    .join(" ");

  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <path d={path} fill="none" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

interface ServiceTableProps {
  services: ServiceStat[];
  windowRange: { from: string; to: string; days: number };
  onSelectService: (service: ServiceName) => void;
}

export function ServiceTable({ services, windowRange, onSelectService }: ServiceTableProps) {
  const [sort, setSort] = useState<SortState>({ key: "errorRate", direction: "desc" });

  const toggleSort = (key: SortKey) => {
    setSort((current) =>
      current.key === key
        ? { key, direction: current.direction === "desc" ? "asc" : "desc" }
        : { key, direction: "desc" },
    );
  };

  const sorted = [...services].sort((a, b) => compare(a, b, sort));
  const singleDay = windowRange.days <= 1;

  return (
    <section className="services" aria-labelledby="services-title">
      <div className="services-head">
        <h2 id="services-title">Services</h2>
        <p>{formatDateRange(windowRange.from, windowRange.to)}</p>
      </div>
      <div className="table-wrap card" tabIndex={0} role="region" aria-label="Service breakdown">
        <table>
          <caption className="sr-only">
            Per-service usage for {formatDateRange(windowRange.from, windowRange.to)}. Sortable by error
            rate, slowest response and spend.
          </caption>
          <thead>
            <tr>
              <th scope="col">Service</th>
              <th scope="col" className="num">
                Requests
              </th>
              {SORTABLE_COLUMNS.map((column) => {
                const active = sort.key === column.key;
                const ariaSort = active
                  ? sort.direction === "asc"
                    ? "ascending"
                    : "descending"
                  : "none";
                return (
                  <th key={column.key} scope="col" className="num" aria-sort={ariaSort}>
                    <button type="button" className="th-sort" onClick={() => toggleSort(column.key)}>
                      {column.label}
                      <span aria-hidden="true" className="sort-glyph">
                        {active ? (sort.direction === "asc" ? "▲" : "▼") : "↕"}
                      </span>
                    </button>
                  </th>
                );
              })}
              <th scope="col" className="spark-col">
                Requests trend
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 ? (
              <tr>
                <td colSpan={6}>No data for this filter</td>
              </tr>
            ) : (
              sorted.map((service) => (
                <tr
                  key={service.name}
                  className="row-clickable"
                  onClick={() => onSelectService(service.name)}
                >
                  <th scope="row">
                    <button
                      type="button"
                      className="row-button"
                      aria-label={`Filter the dashboard to ${service.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        onSelectService(service.name);
                      }}
                    >
                      {service.name}
                    </button>
                  </th>
                  <td className="num">{formatInt(service.requests)}</td>
                  <td className="num">{formatPercent(service.errorRate)}</td>
                  <td className="num">
                    {service.p95Ms === null ? (
                      <span className="muted">unavailable</span>
                    ) : (
                      formatDuration(service.p95Ms)
                    )}
                  </td>
                  <td className="num">{formatMoney(service.spend)}</td>
                  <td className="spark-cell">
                    {!singleDay && service.spark.length > 1 ? (
                      <Sparkline values={service.spark} />
                    ) : (
                      <span className="muted" aria-hidden="true">
                        –
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
