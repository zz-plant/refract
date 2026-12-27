import { createEventIdentity, type EvidenceEvent } from "@refract-org/evidence-graph";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FAKE_API, type FakeMediaWikiOptions, installFakeMediaWiki } from "../../../../tests/support/fake-mediawiki.js";
import { withAttribution } from "../attribution.js";
import { runAnalyze } from "../commands/analyze.js";
import { runExport } from "../commands/export.js";

const OPTIONS: FakeMediaWikiOptions = {
  history: [
    { revid: 1, timestamp: "2026-01-01T00:00:00Z", content: "The bridge opened in 2031.", user: "Alice" },
    {
      revid: 2,
      timestamp: "2026-01-02T00:00:00Z",
      content: "The bridge opened in 2031 and carries four lanes.",
      user: "192.0.2.17",
      anon: true,
    },
    {
      revid: 3,
      timestamp: "2026-01-03T00:00:00Z",
      content: "The bridge opened in 2031.",
      user: "Bob",
      comment: "Reverted edits by [[Special:Contributions/192.0.2.17|192.0.2.17]]",
    },
    {
      revid: 4,
      timestamp: "2026-01-04T00:00:00Z",
      content: "The bridge opened in 2031. It has a cycle path.",
      user: "Alice",
    },
  ],
  moveLog: {
    Bridge: [
      {
        logid: 900,
        title: "Bridge",
        timestamp: "2026-01-02T12:00:00Z",
        target: "Bridge (structure)",
        comment: "rename",
      },
    ],
  },
  users: {
    Alice: { registration: "2004-01-01T00:00:00Z" },
    Bob: { registration: "2026-01-01T00:00:00Z" },
  },
};

let restore: (() => void) | undefined;
afterEach(() => {
  restore?.();
  vi.restoreAllMocks();
});

describe("streaming full-history analysis", () => {
  it("emits the same annotated events in the same order as the buffered path", async () => {
    restore = installFakeMediaWiki(OPTIONS);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const buffered = await runAnalyze(
      "Bridge",
      "detailed",
      undefined,
      undefined,
      undefined,
      false,
      FAKE_API,
      undefined,
      undefined,
      undefined,
      undefined,
      { recordObservation: false },
    );
    restore();
    restore = installFakeMediaWiki(OPTIONS);
    const streamed: EvidenceEvent[] = [];
    const streaming = await runAnalyze(
      "Bridge",
      "detailed",
      undefined,
      undefined,
      undefined,
      false,
      FAKE_API,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        recordObservation: false,
        onEvent: (event) => streamed.push(structuredClone(event)),
      },
    );

    expect(streamed).toEqual(buffered.events);
    expect(streaming.events).toEqual([]);
    expect(streaming.coverage).toEqual(buffered.coverage);
    expect(streaming.attribution).toEqual(buffered.attribution);
    expect(streaming.revisions.map((r) => r.revId)).toEqual(buffered.revisions.map((r) => r.revId));
    expect(streamed.some((e) => e.eventType === "page_moved")).toBe(true);
    expect(streamed.some((e) => e.actorCohort?.actorClass === "registered")).toBe(true);
    expect(streamed.some((e) => e.actorCohort?.accountAge !== undefined)).toBe(true);
  });

  it("matches the buffered path for hidden revisions and visibility logs", async () => {
    const hiddenOptions: FakeMediaWikiOptions = {
      history: [
        { revid: 1, timestamp: "2024-01-01T00:00:00Z", content: "The lighthouse stands on the cliff.", user: "Alice" },
        {
          revid: 2,
          timestamp: "2024-01-02T00:00:00Z",
          content: "The lighthouse stands on the cliff. The keeper lives at 12 Harbour Lane.",
          comment: "calling the keeper names",
          hidden: ["text", "summary"],
          user: "Bob",
        },
        {
          revid: 3,
          timestamp: "2024-01-03T00:00:00Z",
          content: "The lighthouse stands on the cliff. It was built in 1871.",
          user: "Alice",
        },
      ],
      visibilityLog: {
        Lighthouse: [
          {
            logid: 900,
            title: "Lighthouse",
            timestamp: "2024-01-09T00:00:00Z",
            comment: "[[WP:RD4|RD4]]: Oversightable information",
            params: { type: "revision", ids: [2], old: { bitmask: 0 }, new: { bitmask: 3 } },
          },
        ],
      },
    };
    restore = installFakeMediaWiki(hiddenOptions);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const buffered = await runAnalyze(
      "Lighthouse",
      "detailed",
      undefined,
      undefined,
      undefined,
      false,
      FAKE_API,
      undefined,
      undefined,
      undefined,
      undefined,
      { recordObservation: false },
    );
    restore();
    restore = installFakeMediaWiki(hiddenOptions);
    const streamed: EvidenceEvent[] = [];
    const streaming = await runAnalyze(
      "Lighthouse",
      "detailed",
      undefined,
      undefined,
      undefined,
      false,
      FAKE_API,
      undefined,
      undefined,
      undefined,
      undefined,
      { recordObservation: false, onEvent: (event) => streamed.push(structuredClone(event)) },
    );
    expect(streamed).toEqual(buffered.events);
    expect(streaming.coverage).toEqual(buffered.coverage);
    expect(streaming.coverage?.unavailableRevisionIds).toEqual([2]);
    expect(JSON.stringify(streamed)).not.toContain("Harbour Lane");
  });

  it("streams export NDJSON with the same lines as the buffered path", async () => {
    restore = installFakeMediaWiki(OPTIONS);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const buffered = await runAnalyze(
      "Bridge",
      "detailed",
      undefined,
      undefined,
      undefined,
      false,
      FAKE_API,
      undefined,
      undefined,
      undefined,
      undefined,
      { recordObservation: false },
    );
    const expected = buffered.events.map((event) =>
      JSON.stringify({
        ...withAttribution(event, buffered.attribution),
        eventId: event.eventId ?? createEventIdentity(event),
      }),
    );
    restore();
    restore = installFakeMediaWiki(OPTIONS);
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: string) => {
      lines.push(line);
    });
    await runExport("Bridge", "ndjson", FAKE_API);
    expect(lines).toEqual(expected);
  });

  it("still delivers events through onEvent when the buffered fallback is used", async () => {
    restore = installFakeMediaWiki(OPTIONS);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const streamed: EvidenceEvent[] = [];
    // A pinned range is not eligible for streaming, so the buffered path runs
    // and delivers its events through the same callback.
    const result = await runAnalyze(
      "Bridge",
      "detailed",
      1,
      4,
      undefined,
      false,
      FAKE_API,
      undefined,
      undefined,
      undefined,
      undefined,
      { recordObservation: false, onEvent: (event) => streamed.push(event) },
    );
    expect(result.events.length).toBeGreaterThan(0);
    expect(streamed).toEqual(result.events);
  });
});
