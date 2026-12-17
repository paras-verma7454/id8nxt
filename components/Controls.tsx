import { CANONICAL_SERVICES, type ServiceName } from "@/lib/types";

export const RANGE_OPTIONS = [7, 14, 30] as const;
export type RangeDays = (typeof RANGE_OPTIONS)[number];

interface ControlsProps {
  service: ServiceName | "";
  rangeDays: RangeDays;
  onServiceChange: (service: ServiceName | "") => void;
  onRangeChange: (days: RangeDays) => void;
}

// Native, labeled controls: a select for the service and radios for the range presets.
export function Controls({ service, rangeDays, onServiceChange, onRangeChange }: ControlsProps) {
  return (
    <section className="controls card" aria-labelledby="controls-title">
      <h2 id="controls-title" className="sr-only">
        Filters
      </h2>
      <div className="control">
        <label htmlFor="service-filter">Service</label>
        <select
          id="service-filter"
          value={service}
          onChange={(event) => onServiceChange(event.target.value as ServiceName | "")}
        >
          <option value="">All services</option>
          {CANONICAL_SERVICES.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>
      <fieldset className="control">
        <legend>Time range</legend>
        <div className="presets">
          {RANGE_OPTIONS.map((days) => (
            <label key={days} className="preset">
              <input
                type="radio"
                name="range"
                value={days}
                checked={rangeDays === days}
                onChange={() => onRangeChange(days)}
              />
              <span>{days} days</span>
            </label>
          ))}
        </div>
      </fieldset>
    </section>
  );
}
