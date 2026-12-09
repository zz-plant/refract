/**
 * A page's edit protection over time, from its protection log.
 *
 * Each entry records the whole setting it leaves, so an entry ends the period
 * before it. A protection or a change starts a new period at the level it set;
 * an unprotection, or a change that keeps only move protection, starts none. A
 * period also ends at its own expiry when that comes first. The same entries,
 * in any order, always give the same periods.
 */

/** A protection log entry as `protectionPeriods` reads it: `fetchProtectionLogs` gives this, with `level` and `expiry`. */
export interface ProtectionPeriodEntry {
  timestamp: string;
  /** "move_prot" carries protection to a moved page's new title and is skipped. */
  action: string;
  /** The level the entry set, or absent for one that sets none (an unprotection, a move-only protection). */
  level?: "semi" | "extended" | "full" | "template";
  /** When that level was due to end: an ISO time, null for none, absent when the entry doesn't say. */
  expiry?: string | null;
}

/** One stretch of protection at one level. */
export interface ProtectionPeriod {
  /** When the entry that set it was logged. */
  from: string;
  /** When it expired, was lifted or was replaced, whichever came first; null while in force with no end set. */
  until: string | null;
  level: "semi" | "extended" | "full" | "template";
  /** The entry gave no expiry, so `until` is only where a later entry ended it, or null if none did. */
  expiryUnknown?: true;
  /** The index, in the entries given, of the entry that set it. */
  entry: number;
}

/**
 * The protection periods in a page's protection log, oldest first. Periods
 * that end where they begin, such as a protection changed again the same
 * second, are left out.
 */
export function protectionPeriods(entries: readonly ProtectionPeriodEntry[]): ProtectionPeriod[] {
  const order = entries.map((entry, index) => ({ index, at: Date.parse(entry.timestamp) }));
  order.sort((a, b) => a.at - b.at || a.index - b.index);
  const periods: ProtectionPeriod[] = [];
  const close = (at: string) => {
    const last = periods[periods.length - 1];
    if (last && (last.until === null || Date.parse(last.until) > Date.parse(at))) last.until = at;
  };
  for (const { index } of order) {
    const entry = entries[index];
    if (entry.action !== "protect" && entry.action !== "modify" && entry.action !== "unprotect") continue;
    close(entry.timestamp);
    if (entry.action === "unprotect" || !entry.level) continue;
    periods.push({
      from: entry.timestamp,
      until: entry.expiry ?? null,
      level: entry.level,
      ...(entry.expiry === undefined ? { expiryUnknown: true as const } : {}),
      entry: index,
    });
  }
  return periods.filter((p) => p.until === null || Date.parse(p.until) > Date.parse(p.from));
}

/** The period in force at a time, or null when the page was unprotected then. */
export function protectionAt<P extends { from: string; until: string | null }>(
  periods: readonly P[],
  at: string,
): P | null {
  const t = Date.parse(at);
  for (let i = periods.length - 1; i >= 0; i--) {
    const p = periods[i];
    if (Date.parse(p.from) > t) continue;
    return p.until === null || Date.parse(p.until) > t ? p : null;
  }
  return null;
}
