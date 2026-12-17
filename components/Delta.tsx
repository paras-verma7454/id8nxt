import { formatDelta } from "./format";

export type DeltaTone = "invert" | "spend" | "neutral";

interface DeltaProps {
  value: number | null;
  unit: "pp" | "pct";
  tone?: DeltaTone;
  label?: string;
}

// Direction is always spelled out with an arrow glyph plus the number, never color alone.
export function Delta({ value, unit, tone = "neutral", label = "vs previous window" }: DeltaProps) {
  if (value === null || Number.isNaN(value)) {
    return (
      <span className="delta delta-flat">
        <span aria-hidden="true">–</span> no comparison
      </span>
    );
  }

  const direction = value > 0 ? "up" : value < 0 ? "down" : "flat";

  // A requests drop beyond this share is worth warning about: traffic loss can be an outage.
  const REQUESTS_DROP_WARN_PCT = -20;
  let style = "delta-flat";
  if (direction === "up" && tone === "invert") style = "delta-bad";
  else if (direction === "down" && tone === "invert") style = "delta-good";
  else if (direction === "up" && tone === "spend") style = "delta-warn";
  else if (direction === "down" && tone === "neutral" && value < REQUESTS_DROP_WARN_PCT) style = "delta-warn";

  const arrow = direction === "up" ? "▲" : direction === "down" ? "▼" : "–";
  const spoken = direction === "up" ? "up" : direction === "down" ? "down" : "unchanged";

  return (
    <span className={`delta ${style}`}>
      <span aria-hidden="true">{arrow}</span>
      <span className="sr-only">{spoken} </span>
      <span>{formatDelta(value, unit)}</span>
      <span className="delta-label">{label}</span>
    </span>
  );
}
