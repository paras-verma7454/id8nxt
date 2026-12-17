import type { DataNote, NoteType } from "@/lib/types";
import { formatDate, plainLanguage } from "./format";

const NOTE_LABELS: Record<NoteType, string> = {
  duplicate: "Duplicate rows removed",
  reassigned: "Rows reassigned to the right service",
  dropped_collision: "Conflicting rows dropped",
  null_p95: "Rows with no response time",
  negative_cost: "Rows with negative spend",
  invalid_record: "Invalid records skipped",
};

function formatDates(dates: string[]): string {
  const unique = Array.from(new Set(dates)).sort();
  if (unique.length === 0) return "";
  const shown = unique.slice(0, 4).map(formatDate).join(", ");
  return unique.length > 4 ? `${shown} +${unique.length - 4} more` : shown;
}

// Expandable chip in the header: what the cleaning pipeline had to fix.
export function NotesChip({ notes }: { notes: DataNote[] }) {
  if (notes.length === 0) return null;

  return (
    <details className="notes">
      <summary className="notes-chip">
        Data notes
        <span className="notes-count">{notes.length}</span>
      </summary>
      <div className="notes-panel">
        <p className="notes-title">What was cleaned up</p>
        <p className="notes-intro">
          The source feed had a few rough edges. These were handled before the numbers were built.
        </p>
        <ul className="notes-list">
          {notes.map((note) => (
            <li key={note.type} className="note">
              <div className="note-head">
                <span className="note-label">{NOTE_LABELS[note.type]}</span>
                <span className="note-count">{note.count}</span>
              </div>
              {note.dates.length > 0 && <p className="note-dates">{formatDates(note.dates)}</p>}
              {note.message && <p className="note-message">{plainLanguage(note.message)}</p>}
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
