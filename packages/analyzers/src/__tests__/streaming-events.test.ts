import {
  buildRevisionEvents,
  createRevisionEventStepper,
  type RevisionStreamCheckpoint,
  streamRevisionEvents,
} from "@refract-org/analyzers";
import type { EvidenceEvent, Revision } from "@refract-org/evidence-graph";
import { createEventIdentity } from "@refract-org/evidence-graph";
import { describe, expect, it } from "vitest";

function makeRevision(revId: number, minuteOffset: number, content: string, extra: Partial<Revision> = {}): Revision {
  return {
    revId,
    parentId: revId > 1 ? revId - 1 : undefined,
    pageId: 100,
    pageTitle: "Streaming Test Page",
    timestamp: new Date(Date.UTC(2025, 0, 1, 0, minuteOffset)).toISOString(),
    user: `Editor_${revId % 4}`,
    comment: `Edit ${revId}`,
    content,
    size: content.length,
    minor: false,
    ...extra,
  };
}

function buildTestHistory(): Revision[] {
  const base = [
    "'''Alpha''' is a planetary body in the outer solar system.<ref name=\"nasa\">{{cite web|url=https://nasa.gov/alpha|title=Alpha}}</ref>",
    "",
    "== History ==",
    "The first telescopic observation of Alpha occurred in 1930 at Lowell Observatory.",
    "Subsequent surveys confirmed its eccentric orbit around the Sun in 1931.",
    "[[Category:Astronomy]]",
  ].join("\n");

  const edited = base.replace(
    "The first telescopic observation of Alpha occurred in 1930 at Lowell Observatory.",
    "The initial telescopic observation of Alpha occurred in 1930 at Lowell Observatory.",
  );

  const removed = [
    "'''Alpha''' is a planetary body in the outer solar system.<ref name=\"nasa\">{{cite web|url=https://nasa.gov/alpha|title=Alpha}}</ref>",
    "",
    "== History ==",
    "Subsequent surveys confirmed its eccentric orbit around the Sun in 1931.",
    "[[Category:Astronomy]]",
  ].join("\n");

  const vandalism = "vandalism";

  const reintroduced = [
    "'''Alpha''' is a planetary body in the outer solar system.<ref name=\"nasa\">{{cite web|url=https://nasa.gov/alpha|title=Alpha}}</ref>",
    "",
    "== History ==",
    "The initial telescopic observation of Alpha occurred in 1930 at Lowell Observatory.",
    "Subsequent surveys confirmed its eccentric orbit around the Sun in 1931.",
    "A new spacecraft flyby in 2015 revealed nitrogen ice plains across the surface.",
    "[[Category:Astronomy]]",
    "[[Category:Solar System]]",
  ].join("\n");

  return [
    makeRevision(1, 0, base),
    makeRevision(2, 10, edited),
    makeRevision(3, 20, removed),
    makeRevision(4, 30, vandalism),
    makeRevision(5, 40, removed, { comment: "Reverted vandalism" }),
    makeRevision(6, 50, "", { contentAvailable: false }),
    makeRevision(7, 60, reintroduced),
    makeRevision(8, 70, edited),
  ];
}

async function* asAsyncStream(revs: readonly Revision[]): AsyncGenerator<Revision> {
  for (const rev of revs) {
    yield rev;
  }
}

describe("streaming revision event pipeline", () => {
  it("streamRevisionEvents produces byte-identical events and IDs to buildRevisionEvents", async () => {
    const history = buildTestHistory();
    const batch = buildRevisionEvents(history);

    const streamed: EvidenceEvent[] = [];
    for await (const event of streamRevisionEvents(asAsyncStream(history))) {
      streamed.push(event);
    }

    expect(streamed).toEqual(batch);
    expect(streamed.map(createEventIdentity)).toEqual(batch.map(createEventIdentity));
  });

  it("resuming from a JSON-serialized checkpoint produces identical events to a single full run", () => {
    const history = buildTestHistory();
    const full = buildRevisionEvents(history);

    const stepperA = createRevisionEventStepper();
    expect(stepperA.checkpoint()).toBeNull();

    const firstHalf: EvidenceEvent[] = [];
    for (const rev of history.slice(0, 4)) {
      firstHalf.push(...stepperA.step(rev));
    }

    const rawCheckpoint = stepperA.checkpoint();
    expect(rawCheckpoint).not.toBeNull();
    // Round-trip through JSON to verify full serializability
    const restored: RevisionStreamCheckpoint = JSON.parse(JSON.stringify(rawCheckpoint));

    const stepperB = createRevisionEventStepper({ checkpoint: restored });
    const secondHalf: EvidenceEvent[] = [];
    for (const rev of history.slice(4)) {
      secondHalf.push(...stepperB.step(rev));
    }

    const combined = [...firstHalf, ...secondHalf];
    expect(combined).toEqual(full);
    expect(combined.map(createEventIdentity)).toEqual(full.map(createEventIdentity));
  });

  it("streams 300 revisions incrementally without losing identity-revert detection", async () => {
    const revs: Revision[] = [];
    const base = "'''Planet''' orbits the Sun every 248 years with a highly inclined trajectory.";
    for (let i = 1; i <= 300; i++) {
      const content =
        i % 50 === 0
          ? "blank"
          : i % 50 === 1 && i > 1
            ? base
            : `${base} Observation number ${i} recorded additional spectroscopic data.`;
      revs.push(makeRevision(i, i, content));
    }

    let count = 0;
    let identityReverts = 0;
    for await (const event of streamRevisionEvents(asAsyncStream(revs))) {
      count++;
      if (event.eventType === "revert_detected" && event.deterministicFacts.some((f) => f.fact === "identity_revert")) {
        identityReverts++;
      }
    }

    expect(count).toBeGreaterThan(300);
    expect(identityReverts).toBeGreaterThanOrEqual(5);
  });
});
