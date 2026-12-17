import type { SeriesPoint } from "@/lib/types";
import { formatCompact, formatDate, formatDateRange, formatPercent } from "./format";

const WIDTH = 720;
const PAD = 6;

function xAt(index: number, count: number): number {
  if (count <= 1) return WIDTH / 2;
  return PAD + (index * (WIDTH - PAD * 2)) / (count - 1);
}

function linePath(points: Array<{ x: number; y: number }>): string {
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)},${point.y.toFixed(1)}`)
    .join(" ");
}

function tickIndices(count: number): number[] {
  if (count <= 6) return Array.from({ length: count }, (_, index) => index);
  const ticks = new Set<number>();
  for (let i = 0; i < 6; i += 1) ticks.add(Math.round((i * (count - 1)) / 5));
  return Array.from(ticks);
}

// Two stacked mini-charts sharing one x-axis. Each chart has its own scale; no dual axis.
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
  const requestsHeight = 120;
  const errorsHeight = 84;

  const peakRequests = Math.max(0, ...series.map((point) => point.requests));
  const peakErrorRate = Math.max(0, ...series.map((point) => point.errorRate));
  const maxRequests = Math.max(1, peakRequests);
  const maxErrorRate = Math.max(0.005, peakErrorRate);

  const requestY = (value: number) => requestsHeight - 3 - (value / maxRequests) * (requestsHeight - 14);
  const errorY = (value: number) => errorsHeight - 3 - (value / maxErrorRate) * (errorsHeight - 12);

  const requestPoints = series.map((point, index) => ({ x: xAt(index, count), y: requestY(point.requests) }));
  const errorPoints = series.map((point, index) => ({ x: xAt(index, count), y: errorY(point.errorRate) }));

  const baseline = requestsHeight - 3;
  const areaPath = `M${requestPoints[0].x.toFixed(1)},${baseline} ${linePath(requestPoints).replace(/^M/, "L")} L${requestPoints[count - 1].x.toFixed(1)},${baseline} Z`;

  const first = series[0].date;
  const last = series[count - 1].date;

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
        <svg
          className="chart-svg chart-svg-requests"
          viewBox={`0 0 ${WIDTH} ${requestsHeight}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`Daily requests from ${formatDate(first)} to ${formatDate(last)}, peaking at ${formatCompact(peakRequests)}.`}
        >
          <defs>
            <linearGradient id="requestsFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" className="requests-fill-top" />
              <stop offset="100%" className="requests-fill-bottom" />
            </linearGradient>
          </defs>
          {count === 1 ? (
            <line
              x1={WIDTH / 2 - 8}
              x2={WIDTH / 2 + 8}
              y1={requestPoints[0].y}
              y2={requestPoints[0].y}
              className="chart-line-requests"
              vectorEffect="non-scaling-stroke"
            />
          ) : (
            <>
              <path d={areaPath} fill="url(#requestsFill)" />
              <path
                d={linePath(requestPoints)}
                className="chart-line-requests"
                fill="none"
                vectorEffect="non-scaling-stroke"
              />
            </>
          )}
        </svg>
      </div>

      <div className="chart-block">
        <div className="chart-meta">
          <h3>Error rate</h3>
          <span>peak {formatPercent(peakErrorRate)}</span>
        </div>
        <svg
          className="chart-svg chart-svg-errors"
          viewBox={`0 0 ${WIDTH} ${errorsHeight}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`Daily error rate from ${formatDate(first)} to ${formatDate(last)}, peaking at ${formatPercent(peakErrorRate)}.`}
        >
          {count === 1 ? (
            <line
              x1={WIDTH / 2 - 8}
              x2={WIDTH / 2 + 8}
              y1={errorPoints[0].y}
              y2={errorPoints[0].y}
              className="chart-line-error"
              vectorEffect="non-scaling-stroke"
            />
          ) : (
            <path
              d={linePath(errorPoints)}
              className="chart-line-error"
              fill="none"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
      </div>

      <div className="chart-axis" aria-hidden="true">
        {tickIndices(count).map((index) => {
          const pct = (xAt(index, count) / WIDTH) * 100;
          const align =
            index === 0 ? "translateX(0)" : index === count - 1 ? "translateX(-100%)" : "translateX(-50%)";
          return (
            <span key={index} className="axis-tick" style={{ left: `${pct}%`, transform: align }}>
              {formatDate(series[index].date)}
            </span>
          );
        })}
      </div>
    </section>
  );
}
