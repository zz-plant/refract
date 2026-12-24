import { describe, expect, it } from "vitest";
import { wordingRuns } from "../wording-runs.js";

type Sample = { revId: number; timestamp: string; head: string };
const s = (revId: number, timestamp: string, head: string): Sample => ({ revId, timestamp, head });
/** Same when the heads share their first word: enough to show a run matched against its first sample. */
const firstWord = (a: Sample, b: Sample) => a.head.split(" ")[0] === b.head.split(" ")[0];
const NOW = Date.parse("2024-01-01T00:00:00Z");

describe("wordingRuns", () => {
  it("groups samples into runs and times each to the next run, the last to now", () => {
    const runs = wordingRuns(
      [
        s(1, "2020-01-01T00:00:00Z", "ideology of towns"),
        s(2, "2020-06-01T00:00:00Z", "ideology of villages"),
        s(3, "2021-01-01T00:00:00Z", "movement of towns"),
        s(4, "2023-01-01T00:00:00Z", "doctrine of towns"),
      ],
      { same: firstWord, now: NOW },
    );
    expect(runs.map((r) => [r.first.revId, r.latest.revId, r.samples.length, r.until, r.days])).toEqual([
      [1, 2, 2, "2021-01-01T00:00:00Z", 366],
      [3, 3, 1, "2023-01-01T00:00:00Z", 730],
      [4, 4, 1, null, 365],
    ]);
  });

  it("matches each sample against the run's first, so a run can drift", () => {
    // b matches a, c matches b but not a: c starts a run.
    const chain = (x: Sample, y: Sample) => Math.abs(x.revId - y.revId) <= 1;
    const runs = wordingRuns(
      [s(1, "2020-01-01T00:00:00Z", "a"), s(2, "2020-02-01T00:00:00Z", "b"), s(3, "2020-03-01T00:00:00Z", "c")],
      { same: chain, now: NOW },
    );
    expect(runs.map((r) => r.samples.map((x) => x.revId))).toEqual([[1, 2], [3]]);
  });

  it("gives as `before` the latest earlier sample that reads differently, not always the one just before", () => {
    // The first run's last sample (2) already matches the next wording (3), so the change lies after 1.
    const near = (x: Sample, y: Sample) => Math.abs(x.revId - y.revId) <= 1;
    const runs = wordingRuns(
      [s(1, "2020-01-01T00:00:00Z", "a"), s(2, "2020-02-01T00:00:00Z", "b"), s(3, "2020-03-01T00:00:00Z", "c")],
      { same: near, now: NOW },
    );
    expect(runs[0].before).toBeNull();
    expect(runs[1].before?.revId).toBe(1);
  });

  it("gives nothing for no samples, and rounds days to the nearest", () => {
    expect(wordingRuns([], { same: firstWord, now: NOW })).toEqual([]);
    const [run] = wordingRuns([s(1, "2023-12-31T11:00:00Z", "a")], { same: firstWord, now: NOW });
    expect(run.days).toBe(1);
  });
});
