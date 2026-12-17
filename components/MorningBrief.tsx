"use client";

import { useState } from "react";
import type { BriefLine } from "@/lib/types";
import { plainLanguage } from "./format";

const ICONS: Record<BriefLine["kind"], string> = {
  alert: "!",
  spend: "$",
  traffic: "≈",
};

// Up to three plain-language lines, with an optional hint, dismissible for the session.
export function MorningBrief({ lines }: { lines: BriefLine[] }) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

  const shown = lines.slice(0, 3);

  return (
    <section className="brief card" aria-labelledby="brief-title">
      <div className="brief-head">
        <h2 id="brief-title">Morning brief</h2>
        <button
          type="button"
          className="icon-button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss morning brief"
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>
      {shown.length === 0 ? (
        <p className="muted">Nothing needs attention this morning.</p>
      ) : (
        <ul className="brief-list">
          {shown.map((line, index) => (
            <li key={`${line.kind}-${index}`} className={`brief-line brief-${line.kind}`}>
              <span className="brief-icon" aria-hidden="true">
                {ICONS[line.kind] ?? "•"}
              </span>
              <div className="brief-body">
                <p>{plainLanguage(line.text)}</p>
                {line.hint && <p className="brief-hint">{plainLanguage(line.hint)}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
