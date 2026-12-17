import type { DashboardKpis } from "@/lib/types";
import { Delta } from "./Delta";
import { formatDuration, formatInt, formatPercent, formatSpend } from "./format";

// Three primary cards (error rate, slowest response, spend) plus requests as a smaller context stat.
export function KpiRow({ kpis }: { kpis: DashboardKpis }) {
  const { errorRate, slowestResponse, spend, requests } = kpis;
  const latency = slowestResponse.valueMs;

  return (
    <section className="kpi-section" aria-labelledby="kpi-title">
      <h2 id="kpi-title" className="section-title">
        At a glance
      </h2>
      <div className="kpi-grid">
        <article className="kpi card">
          <h3 className="kpi-label">Error rate</h3>
          <p className="kpi-value">{formatPercent(errorRate.value)}</p>
          <p className="kpi-sub">{formatInt(errorRate.errors)} errors this window</p>
          <Delta value={errorRate.deltaPp} unit="pp" tone="invert" />
          {errorRate.worst && (
            <p className="kpi-foot">
              Highest: {errorRate.worst.service} {formatPercent(errorRate.worst.value)}
            </p>
          )}
        </article>

        <article className="kpi card">
          <h3 className="kpi-label">Slowest response</h3>
          <p className={latency === null ? "kpi-value kpi-value-muted" : "kpi-value"}>
            {latency === null ? "latency unavailable" : formatDuration(latency)}
          </p>
          <p className="kpi-sub">
            {latency === null
              ? "No response times were recorded"
              : slowestResponse.worst
                ? `Slowest: ${slowestResponse.worst.service}`
                : "No service breakdown"}
          </p>
          <Delta value={slowestResponse.deltaPct} unit="pct" tone="invert" />
        </article>

        <article className="kpi card">
          <h3 className="kpi-label">Spend</h3>
          <p className="kpi-value">{formatSpend(spend.value)}</p>
          <p className="kpi-sub">{spend.top ? `Top spender: ${spend.top.service}` : "No spend recorded"}</p>
          <Delta value={spend.deltaPct} unit="pct" tone="spend" />
        </article>
      </div>

      <div className="context-stat">
        <span className="context-label">Requests</span>
        <span className="context-value">{formatInt(requests.value)}</span>
        <Delta value={requests.deltaPct} unit="pct" tone="neutral" />
      </div>
    </section>
  );
}
