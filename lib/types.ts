// Shared contract for the Ops Morning Dashboard.
// This file is the source of truth for names and shapes used by every module.

export const CANONICAL_SERVICES = [
  "auth-api",
  "ledger",
  "media-resize",
  "notifications",
  "payments-api",
  "reports",
  "search",
  "web-gateway",
] as const;

export type ServiceName = (typeof CANONICAL_SERVICES)[number];

// Ratio at which a service is considered "getting worse" in the morning brief.
export const INSIGHT_THRESHOLD = 2;

// Raw shape of one line in data/service-usage.json (before validation).
export interface RawRecord {
  date: string;
  service: string;
  region: string;
  requests: number;
  errors: number;
  p95_ms: number | null;
  cost_usd: number;
}

// A validated, normalized record.
export interface CleanRow {
  date: string;
  service: ServiceName;
  region: string;
  requests: number;
  errors: number;
  p95Ms: number | null;
  costUsd: number;
}

export type NoteType =
  | "duplicate"
  | "reassigned"
  | "dropped_collision"
  | "null_p95"
  | "negative_cost"
  | "invalid_record";

export interface DataNote {
  type: NoteType;
  count: number;
  dates: string[];
  message: string;
}

export interface BriefLine {
  kind: "alert" | "spend" | "traffic";
  text: string;
  hint?: string;
}

export interface ServiceStat {
  name: ServiceName;
  requests: number;
  errorRate: number;
  p95Ms: number | null;
  spend: number;
  spark: number[];
}

export interface SeriesPoint {
  date: string;
  requests: number;
  errors: number;
  errorRate: number;
  p95Ms: number | null;
  spend: number;
}

export interface DashboardKpis {
  requests: { value: number; deltaPct: number | null };
  errorRate: {
    value: number;
    errors: number;
    deltaPp: number | null;
    worst: { service: ServiceName; value: number } | null;
  };
  slowestResponse: {
    valueMs: number | null;
    deltaPct: number | null;
    worst: { service: ServiceName; valueMs: number } | null;
  };
  spend: {
    value: number;
    deltaPct: number | null;
    top: { service: ServiceName; value: number } | null;
  };
}

export interface DashboardResponse {
  window: { from: string; to: string; days: number };
  kpis: DashboardKpis;
  brief: BriefLine[];
  services: ServiceStat[];
  series: SeriesPoint[];
  notes: DataNote[];
}

export type ErrorCode = "BAD_REQUEST" | "SERVICE_NOT_FOUND" | "INTERNAL";

export interface ApiError {
  error: { code: ErrorCode; message: string };
}
