// Due dates are edited as local calendar dates (<input type="date">) and stored as RFC3339 instants.
// A date is sent as local midnight; an instant is shown as its local date. Times set by other clients are kept
// as long as the date input is not changed (TaskDetail only sends due_date when it changed).
import { EMPTY_DATE, isEmptyDate } from "./api";

const pad = (n: number) => String(n).padStart(2, "0");

function localParts(rfc: string): [number, number, number] | null {
  const d = new Date(rfc);
  if (Number.isNaN(d.getTime())) return null;
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()];
}

/** RFC3339 → "YYYY-MM-DD" (local date of the instant); unset → "". */
export function toDateInput(rfc: string | null | undefined): string {
  if (!rfc || isEmptyDate(rfc)) return "";
  const p = localParts(rfc);
  return p ? `${p[0]}-${pad(p[1])}-${pad(p[2])}` : "";
}

/** "YYYY-MM-DD" → RFC3339 of local midnight; "" → the zero date (clears the due date). */
export function fromDateInput(value: string): string {
  const m = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return EMPTY_DATE;
  const d = new Date(0);
  d.setFullYear(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

/** "Y/M/D" in local time, matching what the date input shows. */
export function formatDue(rfc: string): string {
  const p = localParts(rfc);
  return p ? `${p[0]}/${p[1]}/${p[2]}` : "";
}

/** Overdue only once the whole due day (local time) has passed. */
export function isOverdue(rfc: string | null | undefined, now: Date = new Date()): boolean {
  if (!rfc || isEmptyDate(rfc)) return false;
  const p = localParts(rfc);
  if (!p) return false;
  const endOfDay = new Date(p[0], p[1] - 1, p[2] + 1);
  return now.getTime() >= endOfDay.getTime();
}
