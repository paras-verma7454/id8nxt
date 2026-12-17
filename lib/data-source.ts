import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanUsage } from "./clean";
import type { CleanRow, DataNote } from "./types";

export const DATA_PATH = path.join(process.cwd(), "data", "service-usage.json");

export interface UsageData {
  rows: CleanRow[];
  notes: DataNote[];
}

// A corrupt file must fail loudly: cleanUsage alone treats non-arrays as empty.
export function parseUsage(raw: unknown): UsageData {
  if (!Array.isArray(raw)) {
    throw new Error("service-usage.json must contain an array of records");
  }
  const { rows, notes } = cleanUsage(raw);
  return { rows, notes };
}

export function loadUsage(): UsageData {
  const raw: unknown = JSON.parse(readFileSync(DATA_PATH, "utf8"));
  return parseUsage(raw);
}
