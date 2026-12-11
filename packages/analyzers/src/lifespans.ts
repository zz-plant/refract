/**
 * How long things lasted: a wording in a page's lead, an edit before it was
 * undone. `survivalCurve` gives the share of attempts still in force after
 * each length of time; `presenceStretches` gives the stretches of time a
 * page had something, from the states it passed through.
 *
 * Pure: the caller decides what an attempt is and when it ended, and passes
 * the times. No network.
 */

/** One attempt: how long it lasted, or has lasted so far, and whether it ended. */
export interface SurvivalItem {
  hours: number;
  /** False for one still in force, whose `hours` is its age so far. */
  ended: boolean;
}

export interface SurvivalCurve<K extends string = string> {
  /** Attempts counted. */
  count: number;
  /** Of them, how many ended. */
  ended: number;
  /** After each time at which attempts ended, the share still in force. Hours ascending, share descending. */
  steps: { hours: number; share: number }[];
  /** The oldest attempt still in force, at its age so far and the share then; null when every attempt ended. */
  standing: { hours: number; share: number } | null;
  /**
   * The share still in force past each threshold, in the thresholds' order;
   * null when there are no attempts, or the only ones left at that age are
   * still in force and younger than it.
   */
  at: Record<K, number | null>;
}

/**
 * How long attempts lasted, as the share still in force after each length of
 * time: a line that starts at every attempt and steps down as each one ended.
 * An attempt still in force leaves the count at its age so far without a step
 * (Kaplan and Meier's estimate), so the line never treats "hasn't ended yet"
 * as "ended". Leave out attempts whose end couldn't be traced.
 *
 * `thresholds` names ages in hours to read the line at, such as
 * `{ "48h": 48, "30d": 720 }`. Strictly past the oldest attempt still in force,
 * when no attempt that ended had lasted longer, nothing is known, and the share
 * there is null; at that attempt's own age the share is still known.
 */
export function survivalCurve<K extends string = never>(
  items: readonly SurvivalItem[],
  thresholds: Readonly<Record<K, number>> = {} as Record<K, number>,
): SurvivalCurve<K> {
  const sorted = [...items].sort((a, b) => a.hours - b.hours);
  const steps: SurvivalCurve["steps"] = [];
  let standing: SurvivalCurve["standing"] = null;
  let share = 1;
  let left = sorted.length;
  for (let i = 0; i < sorted.length; ) {
    const hours = sorted[i].hours;
    let ended = 0;
    let still = 0;
    for (; i < sorted.length && sorted[i].hours === hours; i++) {
      if (sorted[i].ended) ended++;
      else still++;
    }
    if (ended) {
      share *= 1 - ended / left;
      steps.push({ hours, share });
    }
    if (still) standing = { hours, share };
    left -= ended + still;
  }
  const longest = sorted.at(-1)?.hours ?? 0;
  const shareAt = (hours: number): number | null => {
    if (standing && standing.hours < hours && standing.hours === longest) return null;
    let s = 1;
    for (const p of steps) if (p.hours <= hours) s = p.share;
    return s;
  };
  const keys = Object.keys(thresholds) as K[];
  const at = Object.fromEntries(keys.map((k) => [k, sorted.length ? shareAt(thresholds[k]) : null]));
  return {
    count: sorted.length,
    ended: sorted.filter((a) => a.ended).length,
    steps,
    standing,
    at: at as Record<K, number | null>,
  };
}

/** One state a page passed through: whether it had the thing, from when (an ISO timestamp). */
export interface PresenceState {
  present: boolean;
  from: string;
}

/** A stretch of time the page had the thing. */
export interface PresenceStretch {
  from: string;
  /** When the next state began, or `until` for the last. */
  to: string;
  /** Its length in days, unrounded; negative if `to` is earlier than `from`. */
  days: number;
}

/**
 * The stretches the page had the thing, from its states in order: each
 * present state runs until the next state begins, the last until `until`.
 * Sum `days` for the total time, take the largest for the longest stretch,
 * count them for how many separate stretches.
 */
export function presenceStretches(states: readonly PresenceState[], until: string): PresenceStretch[] {
  const out: PresenceStretch[] = [];
  states.forEach((s, i) => {
    if (!s.present) return;
    const to = i + 1 < states.length ? states[i + 1].from : until;
    out.push({ from: s.from, to, days: (Date.parse(to) - Date.parse(s.from)) / 86_400_000 });
  });
  return out;
}
