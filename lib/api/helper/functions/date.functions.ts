// ═══════════════════════════════════════════════════════════════════
// DATE HELPERS (fest days)
// ═══════════════════════════════════════════════════════════════════

/** Value format produced by <input type="date">. */
export const DATE_INPUT_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Converts an <input type="date"> value ("YYYY-MM-DD") to a full ISO string
 * at UTC midnight, e.g. "2027-01-15" -> "2027-01-15T00:00:00.000Z".
 */
export function dateInputToIso(date: string): string {
  return new Date(`${date}T00:00:00.000Z`).toISOString();
}

/**
 * Converts a stored ISO date (or "YYYY-MM-DD") to an <input type="date">
 * value. Takes the UTC calendar date, matching `dateInputToIso`.
 */
export function isoToDateInput(iso: string | null | undefined): string {
  return iso ? iso.slice(0, 10) : "";
}
