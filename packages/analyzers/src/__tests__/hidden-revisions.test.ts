import type { Revision } from "@refract-org/evidence-graph";
import { describe, expect, it } from "vitest";
import { buildRevisionHiddenEvents, revisionsWithHiddenText, type VisibilityLogRecord } from "../hidden-revisions.js";
import { diffObservations } from "../observation-differ.js";

function rev(revId: number, overrides: Partial<Revision> = {}): Revision {
  return {
    revId,
    parentId: revId - 1,
    pageId: 1,
    pageTitle: "Page",
    timestamp: `2024-01-0${revId}T00:00:00Z`,
    comment: "",
    content: "Text",
    size: 4,
    minor: false,
    ...overrides,
  };
}
const hiddenRev = (revId: number, hidden: Revision["hidden"] = ["text"]) =>
  rev(revId, { hidden, ...(hidden?.includes("text") ? { content: "", contentAvailable: false } : {}) });
const entry = (overrides: Partial<VisibilityLogRecord> = {}): VisibilityLogRecord => ({
  logId: 9,
  timestamp: "2024-02-01T00:00:00Z",
  reason: "Copyright violation",
  revisionIds: [2],
  before: [],
  after: ["text"],
  ...overrides,
});
const facts = (event: { deterministicFacts: { fact: string; detail?: string }[] }) =>
  Object.fromEntries(event.deterministicFacts.map((f) => [f.fact, f.detail]));

describe("buildRevisionHiddenEvents", () => {
  it("says which revision was hidden, when and why, and none of its words", () => {
    const [event, ...rest] = buildRevisionHiddenEvents([rev(1), hiddenRev(2), rev(3)], [entry()]);
    expect(rest).toEqual([]);
    expect(event).toMatchObject({
      eventType: "revision_hidden",
      fromRevisionId: 1,
      toRevisionId: 2,
      before: "",
      after: "",
      timestamp: "2024-02-01T00:00:00Z",
    });
    expect(facts(event)).toEqual({
      revision_hidden: "fields=text current=text",
      hiding_date: "2024-02-01T00:00:00Z",
      hiding_reason: "Copyright violation",
      hiding_log_event: "logId=9",
      revision_timestamp: "2024-01-02T00:00:00Z",
    });
  });

  it("says date and reason are unknown when no log entry accounts for a hidden part", () => {
    const events = buildRevisionHiddenEvents([rev(1), hiddenRev(2, ["text", "editor"])], [entry()]);
    expect(events.map(facts)).toMatchObject([
      { revision_hidden: "fields=text current=text,editor", hiding_reason: "Copyright violation" },
      { revision_hidden: "fields=editor current=text,editor", hiding_date: "unknown", hiding_reason: "unknown" },
    ]);
    expect(events[1].timestamp).toBe("2024-01-02T00:00:00Z");
  });

  it("redacts an editor's name from the logged reason", () => {
    const [event] = buildRevisionHiddenEvents(
      [hiddenRev(2)],
      [entry({ reason: "Attack on [[User:Example|Example]] by 192.0.2.7" })],
    );
    expect(facts(event).hiding_reason).toBe("Attack on [editor] by [editor]");
  });

  it("tells a blank reason from one the log hides", () => {
    const reasons = [entry({ reason: "" }), entry({ reason: undefined })].map(
      (e) => facts(buildRevisionHiddenEvents([hiddenRev(2)], [e])[0]).hiding_reason,
    );
    expect(reasons).toEqual(["none given", "unknown"]);
  });

  it("records each hiding of a revision, and that one was later undone", () => {
    const log = [
      entry({ logId: 3, timestamp: "2024-02-03T00:00:00Z", before: ["text"], after: [] }),
      entry({ logId: 1, timestamp: "2024-02-01T00:00:00Z" }),
      entry({ logId: 4, timestamp: "2024-02-04T00:00:00Z", after: ["summary"] }),
    ];
    const events = buildRevisionHiddenEvents([rev(1), hiddenRev(2, ["summary"])], log);
    expect(events.map((e) => facts(e).revision_hidden)).toEqual([
      "fields=text current=summary",
      "fields=summary current=summary",
    ]);
    // Both have the same revision and section, so re-observation tells them apart by time.
    expect(diffObservations(events.slice(0, 1), events).new).toEqual([events[1]]);
    expect(revisionsWithHiddenText(events)).toEqual(new Set());
  });

  it("reports on older revisions only when asked, and only for hidings logged since then", () => {
    const log = [
      entry({ revisionIds: [2] }),
      entry({ logId: 10, timestamp: "2024-03-01T00:00:00Z", revisionIds: [3] }),
    ];
    const read = [rev(8), rev(9)];
    expect(buildRevisionHiddenEvents(read, log)).toEqual([]);
    const events = buildRevisionHiddenEvents(read, log, { loggedSince: "2024-02-15T00:00:00Z" });
    expect(events.map((e) => [e.fromRevisionId, e.toRevisionId])).toEqual([[0, 3]]);
    expect(facts(events[0]).revision_timestamp).toBeUndefined();
    expect(revisionsWithHiddenText(events)).toEqual(new Set([3]));
    // A quiet window has no revisions at all, and still learns of it.
    expect(buildRevisionHiddenEvents([], log, { loggedSince: "2024-02-15T00:00:00Z" })).toHaveLength(1);
  });
});
