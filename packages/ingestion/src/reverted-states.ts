import type { RevisionMetadata } from "./revision-metadata.js";

export interface RevertedStateOptions {
  /** How soon after the first reverted state the restoration must come. Default 48. */
  windowHours?: number;
  /**
   * Also count states repaired by hand, which leave no `sha1` match: a size
   * change of 30% or more from a surviving state, then, within the window, a
   * revision within 1% of the size before it. Default `true`. See
   * `findRevertedStates` for what it costs.
   */
  nearRestorations?: boolean;
}

export const DEFAULT_REVERTED_STATE_WINDOW_HOURS = 48;

/** A size change at least this share of the size before it can open a near-restoration. */
const NEAR_RESTORATION_CHANGE = 0.3;

/** A later size within this share of the size before the change restores it. */
const NEAR_RESTORATION_TOLERANCE = 0.01;

/**
 * Revisions whose state a later edit undid by restoring an earlier state.
 *
 * Exact restorations: revisions are read in time order, remembering the last
 * revision with each `sha1`. When revision j has the same `sha1` as an
 * earlier revision k that is not directly before it, j put k's text back, and
 * every revision from k+1 to j−1 is a state that was reverted — provided the
 * first of them, k+1, was made no more than `windowHours` before j. The window
 * is measured from the first reverted edit rather than from k, so a page left
 * alone for a year and then vandalised and reverted within the hour still
 * counts. Revisions without a `sha1` (text suppressed) neither restore nor are
 * matched.
 *
 * Near-restorations (`nearRestorations`, on by default) catch damage repaired
 * by hand, which no `sha1` matches: when revision i changes the size of the
 * revision before it, itself not a reverted state, by 30% or more, and a
 * revision j no more than `windowHours` after i comes back within 1% of that
 * earlier size, i to j−1 are reverted states. Anarchism lost a third of its
 * text on 13 October 2004 and got it back by hand four minutes later, 42 bytes
 * short. The cost is a large edit that really was undone by hand and then
 * redone, whose first appearance counts as reverted, and ordinary edits that
 * happen to end the window within 1% of where a large change began. Over
 * Pluto, Anarchism, Stoicism and Mutualism's 35,957 revisions the rule adds 11
 * states to the 9,063 the exact rule finds, and 2 of the 11 are such edits.
 * `nearRestorations: false` gives the exact rule alone.
 *
 * A number for `options` is the window in hours.
 */
export function findRevertedStates(
  metadata: readonly RevisionMetadata[],
  options: number | RevertedStateOptions = {},
): Set<number> {
  const { windowHours = DEFAULT_REVERTED_STATE_WINDOW_HOURS, nearRestorations = true } =
    typeof options === "number" ? { windowHours: options } : options;
  const sorted = [...metadata].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  const times = sorted.map((m) => new Date(m.timestamp).getTime());
  const windowMs = windowHours * 60 * 60 * 1000;
  const lastIndexBySha1 = new Map<string, number>();
  const reverted = new Set<number>();
  for (let j = 0; j < sorted.length; j++) {
    const sha1 = sorted[j].sha1;
    if (!sha1) continue;
    const k = lastIndexBySha1.get(sha1);
    if (k !== undefined && j - k >= 2 && times[j] - times[k + 1] <= windowMs) {
      for (let r = k + 1; r < j; r++) reverted.add(sorted[r].revId);
    }
    lastIndexBySha1.set(sha1, j);
  }
  if (!nearRestorations) return reverted;

  for (let i = 1; i < sorted.length; i++) {
    // A change is measured from a state that survived. Measured from a
    // vandalised one, the revert that repaired it is itself a large change,
    // and the vandal's next blanking brings the size back.
    if (reverted.has(sorted[i - 1].revId)) continue;
    const base = sorted[i - 1].size;
    if (base <= 0 || Math.abs(sorted[i].size - base) < NEAR_RESTORATION_CHANGE * base) continue;
    for (let j = i + 1; j < sorted.length && times[j] - times[i] <= windowMs; j++) {
      if (Math.abs(sorted[j].size - base) <= NEAR_RESTORATION_TOLERANCE * base) {
        for (let r = i; r < j; r++) reverted.add(sorted[r].revId);
        break;
      }
    }
  }
  return reverted;
}
