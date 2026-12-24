/**
 * Runs of one wording across a page's sampled revisions, and how long each
 * held.
 *
 * Each sample is a reading of one revision, such as its definitional sentence
 * and head. A sample continues the current run when `same` takes it for the
 * run's first sample, so a run can drift by copy edits without splitting, and
 * a run's last samples can already match the next wording. A run holds from
 * its first sample to the first sample of the next run, or to `now` for the
 * last. Which runs held long enough to count is the caller's choice.
 *
 * Deterministic and Worker-safe: no network, no Node APIs.
 */

const DAY_MS = 86_400_000;

/** One run of samples that read as the same wording. */
export interface WordingRun<S> {
  /** The run's first sample, whose wording the others matched. */
  first: S;
  /** The run's latest sample, which can read differently from the first. */
  latest: S;
  /** Every sample in the run, oldest first. */
  samples: S[];
  /**
   * The latest earlier sample that `same` doesn't take for this run's first:
   * the change lies after it. Null for the first run, or when every earlier
   * sample already read the same.
   */
  before: S | null;
  /** The first sample's timestamp, and the next run's, or null for the last run. */
  from: string;
  until: string | null;
  /** Days from `from` to `until`, or to `now` for the last run, rounded to the nearest day. */
  days: number;
}

function latestOther<S>(seen: readonly S[], s: S, same: (earlier: S, later: S) => boolean): S | null {
  for (let i = seen.length - 1; i >= 0; i--) if (!same(seen[i], s)) return seen[i];
  return null;
}

/**
 * Groups samples into runs of one wording.
 *
 * @param samples readable samples, oldest first; leave out those with no reading
 * @param options.same whether a sample reads as the same wording as an earlier one; called as `same(earlier, later)`
 * @param options.now when the last run ends, in milliseconds
 */
export function wordingRuns<S extends { timestamp: string }>(
  samples: readonly S[],
  options: { same: (earlier: S, later: S) => boolean; now: number },
): WordingRun<S>[] {
  const { same, now } = options;
  const runs: WordingRun<S>[] = [];
  const seen: S[] = [];
  for (const s of samples) {
    const last = runs[runs.length - 1];
    if (last && same(last.first, s)) {
      last.latest = s;
      last.samples.push(s);
    } else {
      runs.push({
        first: s,
        latest: s,
        samples: [s],
        before: latestOther(seen, s, same),
        from: s.timestamp,
        until: null,
        days: 0,
      });
    }
    seen.push(s);
  }
  runs.forEach((run, i) => {
    run.until = i + 1 < runs.length ? runs[i + 1].from : null;
    run.days = Math.round(((run.until === null ? now : Date.parse(run.until)) - Date.parse(run.from)) / DAY_MS);
  });
  return runs;
}
