/**
 * Reads several revisions in one request, returning what the search tests for
 * each: lead text, a definition head, a whole page. A revision missing from
 * the map is tested as `undefined`. A client's batched section read fits as
 * it is: `(ids) => client.fetchSections(ids, 0)` for leads.
 */
export type BatchFetcher<T> = (revisionIds: number[]) => Promise<ReadonlyMap<number, T>>;

export interface LocateChangeOptions {
  /** Candidates read per round, in one call to the fetcher. Default 8. */
  k?: number;
}

export interface LocatedChange<T> {
  /** The first candidate `isNew` accepted. */
  revisionId: number;
  /** Its position in `candidates`. */
  index: number;
  /** What the fetcher returned for it, so a caller can quote the edit's own wording. */
  value: T | undefined;
  /** The candidate before it, which `isNew` rejected. Absent when the first candidate is the change. */
  previousRevisionId?: number;
  /** Calls made to the fetcher. */
  requests: number;
}

/**
 * The first of `candidates` for which `isNew` holds: the edit that introduced
 * a wording, found between two sampled revisions that bracket it.
 *
 * `candidates` are the revision IDs between the two samples, oldest first,
 * with reverted states already removed (`findRevertedStates` in
 * `@refract-org/ingestion` finds them from `sha1`). Each round reads up to `k`
 * evenly spaced candidates in one call to `fetchLeads` and narrows the range
 * (k+1)-fold, so 300 candidates take three calls at the default `k` of 8.
 * Undefined when there are no candidates or none is new: then the later
 * sample itself, if it is new, is the change.
 *
 * It assumes the change happens once within the bracket: `isNew` is false up
 * to some candidate and true from there on. If the wording came and went in
 * between, the search lands on one of the edits that brought it, not
 * necessarily the first. A reverted state left in the candidates breaks the
 * assumption the same way, which is why they are removed first.
 *
 * Test for the new version, not for the end of the old one. Dating
 * definitions on ism.wiki, two other tests both landed on intermediate drafts
 * whose text did not match the version being dated: "the old wording is gone"
 * and "closer to the new wording than the old". Asking whether a candidate
 * has the new version's wording (sameWording against it, for instance) finds
 * the edit whose text the dated version quotes.
 *
 * The fetcher is passed in, so this module reads no network; a Worker or any
 * other caller supplies the requests.
 */
export async function locateChange<T = string | null>(
  candidates: readonly number[],
  isNew: (value: T | undefined, revisionId: number) => boolean,
  fetchLeads: BatchFetcher<T>,
  options: LocateChangeOptions = {},
): Promise<LocatedChange<T> | undefined> {
  const k = options.k ?? 8;
  if (!Number.isSafeInteger(k) || k < 1) throw new RangeError("k must be a positive integer.");
  // lo is the last candidate known to be old and hi the first known to be
  // new; hi starts one past the end, where the later sample stands.
  let lo = -1;
  let hi = candidates.length;
  let found: T | undefined;
  let requests = 0;
  while (hi - lo > 1) {
    const span = hi - lo;
    const probes = [
      ...new Set(Array.from({ length: k }, (_, j) => lo + Math.round((span * (j + 1)) / (k + 1)))),
    ].filter((i) => i > lo && i < hi);
    const values = await fetchLeads(probes.map((i) => candidates[i]));
    requests++;
    // Probes run oldest first, so the first new one bounds the change from above.
    for (const i of probes) {
      const value = values.get(candidates[i]);
      if (isNew(value, candidates[i])) {
        hi = i;
        found = value;
        break;
      }
      lo = i;
    }
  }
  if (hi === candidates.length) return undefined;
  return {
    revisionId: candidates[hi],
    index: hi,
    value: found,
    ...(hi > 0 ? { previousRevisionId: candidates[hi - 1] } : {}),
    requests,
  };
}

export interface FirstChangeOptions<T> extends LocateChangeOptions {
  /**
   * Values already read, by revision ID, from an earlier search over the same
   * revisions. A candidate among them that `isNew` accepts is checked as a
   * possible earlier change without being read again. Searching several
   * wordings on one article, pass the values each search read to the next.
   */
  seen?: ReadonlyMap<number, T | undefined>;
}

/** n evenly spaced indexes in [from, to]. */
function spaced(from: number, to: number, n: number): number[] {
  return [...new Set(Array.from({ length: n }, (_, j) => from + Math.round(((to - from) * j) / Math.max(1, n - 1))))];
}

/**
 * The first of `candidates` for which `isNew` holds, when the wording may have
 * come and gone between the two samples. `locateChange` finds a change, not
 * necessarily the first, so after each search this reads 16 evenly spaced
 * earlier candidates, the candidates 1, 2, 4, 8… positions back (a wording
 * that flickers does so near a change) and any earlier candidate already seen
 * to be new, and searches again before the earliest that was. It stops when
 * none of them is new.
 *
 * Same arguments and result as `locateChange`. Each revision is read at most
 * once, so the fetcher is called only for revisions not yet read, and
 * `requests` counts those calls, the checks' included. When the change happens
 * once, the result is `locateChange`'s and the checks cost at most one more
 * call per search. Undefined when no candidate is new.
 *
 * ism.wiki dates a wording's first appearance this way (its phrase search and
 * the lag between a source and the article).
 */
export async function locateFirstChange<T = string | null>(
  candidates: readonly number[],
  isNew: (value: T | undefined, revisionId: number) => boolean,
  fetchLeads: BatchFetcher<T>,
  options: FirstChangeOptions<T> = {},
): Promise<LocatedChange<T> | undefined> {
  const seen = new Map<number, T | undefined>(options.seen ?? []);
  const position = new Map(candidates.map((id, i) => [id, i]));
  let requests = 0;
  // Reads each revision once, across the searches and the checks.
  const read: BatchFetcher<T | undefined> = async (ids) => {
    const missing = [...new Set(ids.filter((id) => !seen.has(id)))];
    if (missing.length) {
      const values = await fetchLeads(missing);
      requests++;
      for (const id of missing) seen.set(id, values.get(id));
    }
    return new Map(ids.map((id) => [id, seen.get(id)]));
  };
  let hi = candidates.length;
  for (;;) {
    const found = await locateChange<T | undefined>(candidates.slice(0, hi), isNew, read, { k: options.k });
    const i = found?.index ?? hi;
    const back = Array.from({ length: 20 }, (_, n) => i - 2 ** n);
    const known = [...seen].filter(([id, value]) => isNew(value, id)).map(([id]) => position.get(id) ?? -1);
    const checks = new Set([...spaced(0, i - 1, 16), ...back, ...known]);
    const earlier = [...checks].filter((j) => j >= 0 && j < i).sort((a, b) => a - b);
    const values = await read(earlier.map((j) => candidates[j]));
    const hit = earlier.find((j) => isNew(values.get(candidates[j]), candidates[j]));
    if (hit !== undefined) {
      hi = hit;
      continue;
    }
    if (i === candidates.length) return undefined;
    return {
      revisionId: candidates[i],
      index: i,
      value: seen.get(candidates[i]),
      ...(i > 0 ? { previousRevisionId: candidates[i - 1] } : {}),
      requests,
    };
  }
}
