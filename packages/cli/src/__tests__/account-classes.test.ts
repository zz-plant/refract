import { createEventIdentity, type EvidenceEvent } from "@refract-org/evidence-graph";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FAKE_API, type FakeMediaWikiOptions, installFakeMediaWiki } from "../../../../tests/support/fake-mediawiki.js";
import { setAccountClassesEnabled } from "../account-classes.js";
import { runAnalyze } from "../commands/analyze.js";
import { runExport } from "../commands/export.js";

// A page edited by each kind of account: a registered account, a logged-out
// edit shown by its IP, a bot that reverts it, a temporary account, and an
// account made that morning.
const NAMES = ["Veteran", "192.0.2.17", "Sweeper", "~2026-62375-17", "Newcomer"];
const BASE = "The bridge opened in 2031. It carries four lanes.";
const OPTIONS: FakeMediaWikiOptions = {
  history: [
    { revid: 1, timestamp: "2026-03-01T00:00:00Z", content: BASE, user: "Veteran" },
    {
      revid: 2,
      timestamp: "2026-03-02T00:00:00Z",
      content: "The bridge opened in 2031.",
      user: "192.0.2.17",
      anon: true,
    },
    {
      revid: 3,
      timestamp: "2026-03-02T00:05:00Z",
      content: BASE,
      user: "Sweeper",
      comment: "Reverted edits by [[Special:Contributions/192.0.2.17|192.0.2.17]] to last version by Veteran",
    },
    {
      revid: 4,
      timestamp: "2026-03-04T00:00:00Z",
      content: `${BASE} It has a cycle path.`,
      user: "~2026-62375-17",
      temp: true,
    },
    { revid: 5, timestamp: "2026-03-05T12:00:00Z", content: `${BASE} It has a wide cycle path.`, user: "Newcomer" },
  ],
  users: {
    Veteran: { registration: "2004-01-01T00:00:00Z" },
    Sweeper: { registration: "2010-10-20T17:01:19Z", groups: ["bot", "*", "user"] },
    "~2026-62375-17": { registration: "2026-03-01T00:00:00Z", groups: ["*", "temp"] },
    Newcomer: { registration: "2026-03-05T09:00:00Z" },
  },
};

let restore: (() => void) | undefined;
afterEach(() => {
  restore?.();
  vi.restoreAllMocks();
});

async function analyze(options: FakeMediaWikiOptions): Promise<EvidenceEvent[]> {
  restore?.();
  restore = installFakeMediaWiki(options);
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { events } = await runAnalyze(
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
  return events;
}

describe("account classes on events", () => {
  it("say what kind of account made each change, and how old it was, on actorCohort", async () => {
    const events = await analyze(OPTIONS);
    const cohortAt = (revId: number, type?: string) =>
      events.find((e) => e.toRevisionId === revId && (!type || e.eventType === type))?.actorCohort;

    expect(cohortAt(2)).toMatchObject({ actorClass: "ip" });
    expect(cohortAt(2)?.accountAge).toBeUndefined();
    expect(cohortAt(3, "revert_detected")).toMatchObject({
      actorClass: "bot",
      accountAge: "older",
      revertedActorClass: "ip",
    });
    expect(cohortAt(4)).toMatchObject({ actorClass: "temporary", accountAge: "under_a_week" });
    expect(cohortAt(5)).toMatchObject({ actorClass: "registered", accountAge: "under_a_day" });
    // The run-scoped pseudonyms are as they were.
    expect(cohortAt(5)?.actorPseudonym).toMatch(/^Actor_\d+$/);
  });

  it("put no username or IP address in any exported event", async () => {
    restore = installFakeMediaWiki(OPTIONS);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: string) => lines.push(line));
    await runExport("Bridge", "ndjson", FAKE_API);

    expect(lines.length).toBeGreaterThan(0);
    const output = lines.join("\n");
    expect(output).toContain('"actorClass":"bot"');
    for (const name of NAMES) expect(output).not.toContain(name);
  });

  it("can skip the list=users lookup without changing event IDs", async () => {
    const withClasses = await analyze(OPTIONS);
    setAccountClassesEnabled(false);
    let without: EvidenceEvent[];
    try {
      without = await analyze(OPTIONS);
    } finally {
      setAccountClassesEnabled(true);
    }
    const ids = (events: EvidenceEvent[]) => events.map((e) => createEventIdentity(e)).sort();
    expect(ids(without)).toEqual(ids(withClasses));
    expect(without.find((e) => e.toRevisionId === 5)?.actorCohort?.actorClass).toBeUndefined();
    expect(without.some((e) => e.actorCohort?.accountAge)).toBe(false);
  });

  it("leave every event's ID as it is without them", async () => {
    const withClasses = await analyze(OPTIONS);
    const without = await analyze({ ...OPTIONS, usersUnavailable: true });
    const ids = (events: EvidenceEvent[]) => events.map((e) => createEventIdentity(e)).sort();

    expect(ids(without)).toEqual(ids(withClasses));
    // Without list=users only what the revisions' own flags say remains.
    expect(without.find((e) => e.toRevisionId === 2)?.actorCohort?.actorClass).toBe("ip");
    expect(without.find((e) => e.toRevisionId === 4)?.actorCohort?.actorClass).toBe("temporary");
    expect(without.find((e) => e.toRevisionId === 5)?.actorCohort?.actorClass).toBeUndefined();
    expect(without.some((e) => e.actorCohort?.accountAge)).toBe(false);
  });
});
