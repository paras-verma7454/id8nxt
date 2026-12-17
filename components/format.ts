// Small formatting helpers shared by the dashboard components.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const integer = new Intl.NumberFormat("en-US");

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatInt(value: number): string {
  return integer.format(Math.round(value));
}

function stripZeros(value: string): string {
  if (!value.includes(".")) return value;
  return value.replace(/0+$/, "").replace(/\.$/, "");
}

export function formatCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${stripZeros((value / 1_000_000_000).toFixed(abs >= 10_000_000_000 ? 0 : 1))}B`;
  if (abs >= 1_000_000) return `${stripZeros((value / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1))}M`;
  if (abs >= 1_000) return `${stripZeros((value / 1_000).toFixed(abs >= 10_000 ? 0 : 1))}k`;
  return integer.format(Math.round(value));
}

export function formatPercent(rate: number): string {
  const pct = rate * 100;
  const digits = pct >= 10 ? 1 : 2;
  return `${stripZeros(pct.toFixed(digits))}%`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1000;
  return `${seconds >= 10 ? Math.round(seconds) : stripZeros(seconds.toFixed(1))}s`;
}

export function formatMoney(value: number): string {
  return money.format(value);
}

// A whole window that only has credits is shown as a credit, not a negative bill.
export function formatSpend(value: number): string {
  return value < 0 ? `${money.format(value)} credit` : money.format(value);
}

export function formatDate(iso: string): string {
  const [, month, day] = iso.split("-").map(Number);
  const name = MONTHS[month - 1];
  if (!name || Number.isNaN(day)) return iso;
  return `${name} ${day}`;
}

export function formatDateRange(from: string, to: string): string {
  return from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`;
}

export function formatDelta(value: number, unit: "pp" | "pct"): string {
  const abs = Math.abs(value);
  if (unit === "pp") return `${stripZeros(abs.toFixed(abs < 1 ? 2 : 1))} pp`;
  return `${stripZeros(abs.toFixed(abs >= 10 ? 0 : 1))}%`;
}

// The UI never says "p95"; pipeline messages are translated on the way in.
export function plainLanguage(text: string): string {
  return text.replace(/p95(_ms| ms|Ms)?/gi, "response time");
}

// ISO dates are handled as calendar dates via Date.UTC, never new Date(string).
export function shiftIsoDate(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day) + days * 86_400_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
