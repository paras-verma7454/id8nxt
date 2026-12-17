"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SeriesPoint } from "@/lib/types";
import {
  formatCompact,
  formatDate,
  formatDateRange,
  formatDuration,
  formatInt,
  formatMoney,
  formatPercent,
} from "./format";

// Colors mirror the CSS tokens in globals.css; SVG presentation attributes
// cannot resolve CSS custom properties reliably.
const CHART_GREEN = "#2f7d63";
const CHART_RED = "#b42318";
const GRID = "#eceef2";
const AXIS = "#667085";

interface TooltipItem {
  payload: SeriesPoint;
}

function ChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: TooltipItem[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;

  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-date">{formatDate(point.date)}</p>
      <dl className="chart-tooltip-list">
        <div>
          <dt>Requests</dt>
          <dd>{formatInt(point.requests)}</dd>
        </div>
        <div>
          <dt>Errors</dt>
          <dd>
            {formatInt(point.errors)} ({formatPercent(point.errorRate)})
          </dd>
        </div>
        <div>
          <dt>Slowest</dt>
          <dd>{point.p95Ms === null ? "unavailable" : formatDuration(point.p95Ms)}</dd>
        </div>
        <div>
          <dt>Spend</dt>
          <dd>{formatMoney(point.spend)}</dd>
        </div>
      </dl>
    </div>
  );
}

// Two stacked charts sharing an x-axis and the same margins, so their
// horizontal scales line up exactly. Each has its own y scale (no dual axis).
export function TrendCharts({ series }: { series: SeriesPoint[] }) {
  if (series.length === 0) {
    return (
      <section className="charts card" aria-labelledby="charts-title">
        <h2 id="charts-title">Daily trend</h2>
        <p className="muted">No data for this filter</p>
      </section>
    );
  }

  const count = series.length;
  const single = count === 1;
  const peakRequests = Math.max(0, ...series.map((point) => point.requests));
  const peakErrorRate = Math.max(0, ...series.map((point) => point.errorRate));
  const first = series[0].date;
  const last = series[count - 1].date;
  const margin = { top: 6, right: 6, bottom: 0, left: 6 };

  return (
    <section className="charts card" aria-labelledby="charts-title">
      <div className="charts-head">
        <h2 id="charts-title">Daily trend</h2>
        <p className="charts-window">{formatDateRange(first, last)}</p>
      </div>

      <div className="chart-block">
        <div className="chart-meta">
          <h3>Requests</h3>
          <span>peak {formatCompact(peakRequests)}</span>
        </div>
        <div
          className="chart-canvas"
          role="img"
          aria-label={`Daily requests from ${formatDate(first)} to ${formatDate(last)}, peaking at ${formatCompact(peakRequests)}. Hover a day for details; the services table below has the same values.`}
        >
          <ResponsiveContainer width="100%" height={120}>
            <AreaChart data={series} margin={margin}>
              <defs>
                <linearGradient id="requestsFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={CHART_GREEN} stopOpacity={0.3} />
                  <stop offset="100%" stopColor={CHART_GREEN} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="date" hide />
              <YAxis hide domain={[0, "auto"]} />
              <Tooltip
                content={(props) => (
                  <ChartTooltip
                    active={props.active}
                    payload={props.payload as unknown as TooltipItem[] | undefined}
                  />
                )}
                cursor={{ stroke: AXIS, strokeDasharray: "3 3" }}
              />
              <Area
                type="monotone"
                dataKey="requests"
                stroke={CHART_GREEN}
                strokeWidth={2}
                fill="url(#requestsFill)"
                dot={single ? { r: 4, fill: CHART_GREEN } : false}
                activeDot={{ r: 4 }}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="chart-block">
        <div className="chart-meta">
          <h3>Error rate</h3>
          <span>peak {formatPercent(peakErrorRate)}</span>
        </div>
        <div
          className="chart-canvas"
          role="img"
          aria-label={`Daily error rate from ${formatDate(first)} to ${formatDate(last)}, peaking at ${formatPercent(peakErrorRate)}. Hover a day for details; the services table below has the same values.`}
        >
          <ResponsiveContainer width="100%" height={104}>
            <LineChart data={series} margin={{ ...margin, bottom: 16 }}>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={formatDate}
                tick={{ fontSize: 11.5, fill: AXIS }}
                tickLine={false}
                axisLine={{ stroke: GRID }}
                interval="preserveStartEnd"
                minTickGap={24}
              />
              <YAxis hide domain={[0, "auto"]} />
              <Tooltip
                content={(props) => (
                  <ChartTooltip
                    active={props.active}
                    payload={props.payload as unknown as TooltipItem[] | undefined}
                  />
                )}
                cursor={{ stroke: AXIS, strokeDasharray: "3 3" }}
              />
              <Line
                type="monotone"
                dataKey="errorRate"
                stroke={CHART_RED}
                strokeWidth={2}
                dot={single ? { r: 4, fill: CHART_RED } : false}
                activeDot={{ r: 4 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
}
