import type { Revision } from "@refract-org/evidence-graph";
import { type FullHistoryTelemetry, SUMMARY_REVERT_REGEX } from "./history-telemetry.js";
import type { RevisionOptions } from "./index.js";
import {
  DEFAULT_REVERTED_STATE_WINDOW_HOURS,
  findRevertedStates,
  type RevertedStateOptions,
} from "./reverted-states.js";
import type { RevisionMetadata } from "./revision-metadata.js";

export interface LongitudinalHistoryOptions extends RevisionOptions, Pick<SelectLongitudinalOptions, "timeCoverage"> {
  /** Maximum number of full-text revisions to hydrate across the window (default: 120). */
  maxContentRevisions?: number;
  /**
   * Maximum number of metadata rows to scan at 500/request. Default: no limit,
   * so the whole history in the window is read. With a limit, the rows kept are
   * the newest (`direction: "older"`, the default) or the oldest (`"newer"`),
   * and `coverage.truncated` says whether rows were left out.
   */
  maxMetadataRevisions?: number;
  /** Parallel batch concurrency for `revids=` queries (default: 3, Wikimedia's limit). */
  concurrency?: number;
  /**
   * Leave states that a later edit reverted out of the hydrated sample, and
   * fill their slots with states that survived. See `findRevertedStates`.
   * `true` (the default) uses its defaults: a 48-hour window, near-restorations
   * included. An object sets `windowHours` or `nearRestorations`; `false` keeps
   * every state. Telemetry is computed from the full metadata either way.
   */
  excludeRevertedStates?: boolean | RevertedStateOptions;
}

export interface LongitudinalCoverage {
  /** Metadata rows read, and the population telemetry was computed over. */
  metadataRevisions: number;
  /** Whether the page has revisions in the window that `maxMetadataRevisions` left out. */
  truncated: boolean;
  maxMetadataRevisions?: number;
  /** Which end of the history was kept when truncated. */
  direction: "older" | "newer";
  /** Revisions left out of the sample as reverted states. */
  revertedStatesExcluded: number;
  /** The reverted-state window, when exclusion was on. */
  revertedStateWindowHours?: number;
  /** Whether near-restorations counted as reverts, when exclusion was on. */
  revertedStateNearRestorations?: boolean;
}

export interface LongitudinalHistoryResult {
  metadata: RevisionMetadata[];
  selectedMetadata: RevisionMetadata[];
  revisions: Revision[];
  telemetry: FullHistoryTelemetry;
  coverage: LongitudinalCoverage;
}

/**
 * Deterministically select a longitudinal subset of revisions spanning the entire
 * multi-year window `[first, last]`:
 * 1. Anchors the first and last revision of each calendar month. When those
 *    exceed 55% of the budget, it takes that many revisions evenly spaced by
 *    position in the history instead, which crowds the sample into busy years.
 *    `timeCoverage` replaces this step with checkpoints evenly spaced in time.
 * 2. Fills the remaining budget with the highest-signal structural edits (largest
 *    `|Δsize|` transitions and explicit reverts) together with their parent revision
 *    so localized transitions are preserved.
 */
export function selectLongitudinalRevisions(
  metadata: readonly RevisionMetadata[],
  maxRevisions: number = 120,
  options?: SelectLongitudinalOptions,
): RevisionMetadata[] {
  return selectLongitudinalRevisionsWithExclusions(metadata, maxRevisions, options).selected;
}

export interface SelectLongitudinalOptions {
  /**
   * Leave out states a later edit reverted (`findRevertedStates`), with its
   * defaults for `true` or the options given. Default for this function:
   * `false`, the selection it has always made; `fetchLongitudinalHistory`
   * turns it on.
   */
  excludeRevertedStates?: boolean | RevertedStateOptions;
  /**
   * The share of the budget, from 0 to 1, spent on checkpoints evenly spaced
   * in time from the first revision to the last: at each, the last revision
   * made at or before it (the last surviving one, with `excludeRevertedStates`).
   * The rest goes to the high-signal picks. A quiet stretch whose checkpoints
   * all land on one revision leaves the spare slots to those picks. Unset, the
   * month anchors are used instead.
   */
  timeCoverage?: number;
}

export function selectLongitudinalRevisionsWithExclusions(
  metadata: readonly RevisionMetadata[],
  maxRevisions: number,
  options?: SelectLongitudinalOptions,
): {
  selected: RevisionMetadata[];
  revertedStates: Set<number>;
  rules?: { windowHours: number; nearRestorations: boolean };
} {
  const timeCoverage = options?.timeCoverage;
  if (timeCoverage !== undefined && !(timeCoverage >= 0 && timeCoverage <= 1)) {
    throw new RangeError(`timeCoverage must be between 0 and 1, got ${timeCoverage}`);
  }
  const exclude = options?.excludeRevertedStates ?? false;
  if (exclude === false) {
    return { selected: selectFromSorted(metadata, maxRevisions, { timeCoverage }), revertedStates: new Set() };
  }
  const rules = {
    windowHours: (exclude === true ? undefined : exclude.windowHours) ?? DEFAULT_REVERTED_STATE_WINDOW_HOURS,
    nearRestorations: (exclude === true ? undefined : exclude.nearRestorations) ?? true,
  };
  const revertedStates = findRevertedStates(metadata, rules);
  // Selection runs over the surviving states only, so size deltas and month
  // anchors are measured between states readers saw for longer than the window.
  // A revert then sits next to the state it restored, a zero-size transition.
  const surviving = metadata.filter((m) => !revertedStates.has(m.revId));
  return {
    selected: selectFromSorted(surviving, maxRevisions, { skipUnchanged: true, timeCoverage }),
    revertedStates,
    rules,
  };
}

function selectFromSorted(
  metadata: readonly RevisionMetadata[],
  maxRevisions: number,
  options: { skipUnchanged?: boolean; timeCoverage?: number } = {},
): RevisionMetadata[] {
  const sorted = [...metadata].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  if (sorted.length <= maxRevisions) return sorted;
  // Too small a budget for the first and the last: none, or only the latest state.
  if (maxRevisions < 2) return maxRevisions >= 1 ? sorted.slice(-1) : [];

  const selectedIndices = new Set<number>([0, sorted.length - 1]);

  // Phase 1: anchors across the entire multi-year range, by calendar month or
  // at moments evenly spaced in time.
  const anchors =
    options.timeCoverage === undefined
      ? monthAnchors(sorted, maxRevisions)
      : timeCheckpoints(sorted, Math.round(maxRevisions * options.timeCoverage));
  for (const idx of anchors) selectedIndices.add(idx);

  // Phase 2: High-signal structural transitions (|Δsize| + non-trivial edits) across the full history
  const scoredTransitions: Array<{ idx: number; score: number }> = [];
  for (let i = 1; i < sorted.length; i++) {
    if (selectedIndices.has(i)) continue;
    const prev = sorted[i - 1];
    const cur = sorted[i];
    // Among surviving states, a revert follows the state it restored: the text
    // did not change, so neither it nor its parent adds a state to the sample.
    if (options.skipUnchanged && cur.sha1 && cur.sha1 === prev.sha1) continue;
    const absDelta = Math.abs(cur.size - prev.size);
    const isRevert = SUMMARY_REVERT_REGEX.test(cur.comment);
    // Prioritize large structural additions/removals and significant reverts
    const score = absDelta + (isRevert ? 1500 : 0);
    scoredTransitions.push({ idx: i, score });
  }
  scoredTransitions.sort((a, b) => b.score - a.score);

  for (const { idx } of scoredTransitions) {
    if (selectedIndices.size >= maxRevisions) break;
    selectedIndices.add(idx);
    if (selectedIndices.size < maxRevisions && idx > 0) {
      selectedIndices.add(idx - 1);
    }
  }

  return [...selectedIndices].sort((a, b) => a - b).map((idx) => sorted[idx]);
}

/**
 * The first and last revision of each calendar month, or, when those exceed
 * 55% of the budget, that many revisions evenly spaced by position.
 */
function monthAnchors(sorted: readonly RevisionMetadata[], maxRevisions: number): number[] {
  const monthFirstIdx = new Map<string, number>();
  const monthLastIdx = new Map<string, number>();
  for (let i = 0; i < sorted.length; i++) {
    const m = sorted[i].timestamp.slice(0, 7);
    if (!monthFirstIdx.has(m)) monthFirstIdx.set(m, i);
    monthLastIdx.set(m, i);
  }
  const monthAnchorBudget = Math.floor(maxRevisions * 0.55);
  const monthIndices = [...new Set([...monthFirstIdx.values(), ...monthLastIdx.values()])].sort((a, b) => a - b);
  if (monthIndices.length <= monthAnchorBudget) return monthIndices;
  return Array.from({ length: monthAnchorBudget }, (_, k) =>
    Math.round((k / Math.max(1, monthAnchorBudget - 1)) * (sorted.length - 1)),
  );
}

/**
 * For `count` moments evenly spaced from the first revision's timestamp to
 * the last's, the index of the last revision made at or before each. Moments
 * in a quiet stretch share an index.
 */
function timeCheckpoints(sorted: readonly RevisionMetadata[], count: number): number[] {
  const times = sorted.map((m) => new Date(m.timestamp).getTime());
  const first = times[0];
  const last = times[times.length - 1];
  const indices: number[] = [];
  let idx = 0;
  for (let k = 0; k < count; k++) {
    const moment = count === 1 ? last : first + ((last - first) * k) / (count - 1);
    while (idx + 1 < times.length && times[idx + 1] <= moment) idx++;
    indices.push(idx);
  }
  return indices;
}
