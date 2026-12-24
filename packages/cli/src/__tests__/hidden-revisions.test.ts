import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EVENT_SCHEMA_VERSION, type Revision } from "@refract-org/evidence-graph";
import { MediaWikiClient } from "@refract-org/ingestion";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FAKE_API,
  type FakeHistoryRevision,
  type FakeMediaWikiOptions,
  fakeMediaWikiStats,
  installFakeMediaWiki,
} from "../../../../tests/support/fake-mediawiki.js";

// The real cache needs bun:sqlite, which these tests do not run under. It keeps the last write of each revision.
const cache = vi.hoisted(() => new Map<number, unknown>());
vi.mock("../commands/cache.js", () => ({
  loadCachedRevisions: async () => [...cache.values()],
  saveRevisions: async (revisions: Revision[]) => {
    for (const { user: _user, ...rev } of revisions) cache.set(rev.revId, rev);
  },
  forgetRevisions: async (ids: number[]) => {
    for (const id of ids) cache.delete(id);
  },
}));

import { runAnalyze } from "../commands/analyze.js";
import { runCron } from "../commands/cron.js";

const SECRET = "The keeper of the lighthouse lives alone at 12 Harbour Lane.";
const SUMMARY = "calling the keeper names";
const BASE = "The lighthouse stands on the northern cliff above the bay.";
const at = (day: number) => `2024-01-0${day}T00:00:00Z`;

const history = (): FakeHistoryRevision[] => [
  { revid: 101, timestamp: at(1), content: BASE },
  { revid: 102, timestamp: at(2), content: `${BASE} It was built in 1871 by the harbour board.` },
  { revid: 103, timestamp: at(3), content: `${BASE} ${SECRET}`, comment: SUMMARY },
  { revid: 104, timestamp: at(4), content: `${BASE} It was built in 1871 by the harbour board.` },
  { revid: 105, timestamp: at(5), content: `${BASE} It was built in 1872 by the harbour board.` },
];
const hide = (revisions: FakeHistoryRevision[]) => {
  revisions[2].hidden = ["text", "summary"];
  return revisions;
};
const entry = (ids: number[] = [103]) => ({
  logid: 900,
  title: "Lighthouse",
  timestamp: "2024-01-09T00:00:00Z",
  comment: "[[WP:RD4|RD4]]: Oversightable information, reported by [[User:Example|Example]]",
  params: { type: "revision", ids, old: { bitmask: 0 }, new: { bitmask: 3 } },
});

let restore: (() => void) | undefined;
const serve = (options: FakeMediaWikiOptions) => {
  restore?.();
  restore = installFakeMediaWiki(options);
};
beforeEach(() => {
  cache.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  restore?.();
  restore = undefined;
  vi.restoreAllMocks();
});
const facts = (event: { deterministicFacts: { fact: string; detail?: string }[] }) =>
  Object.fromEntries(event.deterministicFacts.map((f) => [f.fact, f.detail]));

describe("a revision hidden after it was cached", () => {
  // The cache serves only the default wiki, so no --api here; the fake answers for any host.
  const analyze = () => runAnalyze("Lighthouse", "detailed", 101, 105, undefined, true);
  const contentRequests = () =>
    fakeMediaWikiStats.requests.filter(
      (url) => url.searchParams.get("titles") === "Lighthouse" && url.searchParams.get("rvprop")?.includes("content"),
    );

  it("is shown while the wiki shows it, from the cache, without downloading its text again", async () => {
    serve({ history: history() });
    const first = await analyze();
    expect(JSON.stringify(first.events)).toContain("Harbour Lane");
    serve({ history: history() });
    const second = await analyze();
    expect(contentRequests()).toEqual([]);
    expect(second.events).toEqual(first.events);
  });

  it("leaves the output and the cache, and its hiding is recorded", async () => {
    serve({ history: history() });
    await analyze();
    expect(JSON.stringify([...cache.values()])).toContain("Harbour Lane");

    serve({ history: hide(history()), visibilityLog: { Lighthouse: [entry()] } });
    const { events, revisions, coverage } = await analyze();

    for (const kept of [JSON.stringify(events), JSON.stringify(revisions), JSON.stringify([...cache.values()])]) {
      expect(kept).not.toContain("Harbour Lane");
      expect(kept).not.toContain(SUMMARY);
    }
    expect(coverage?.unavailableRevisionIds).toEqual([103]);
    const hidings = events.filter((e) => e.eventType === "revision_hidden");
    expect(hidings).toHaveLength(1);
    expect(hidings[0]).toMatchObject({ fromRevisionId: 102, toRevisionId: 103, schemaVersion: EVENT_SCHEMA_VERSION });
    expect(facts(hidings[0])).toMatchObject({
      revision_hidden: "fields=text,summary current=text,summary",
      hiding_date: "2024-01-09T00:00:00Z",
      hiding_reason: "[[WP:RD4|RD4]]: Oversightable information, reported by [editor]",
    });
    // The same as a run that never had it cached.
    cache.clear();
    expect((await analyze()).events).toEqual(events);
  });

  it("is dropped from the cache when the wiki no longer lists it at all", async () => {
    serve({ history: history() });
    await analyze();
    const without = history().filter((r) => r.revid !== 103);
    serve({ history: without });
    const { events } = await analyze();
    expect(JSON.stringify(events)).not.toContain("Harbour Lane");
    expect([...cache.keys()].sort()).toEqual([101, 102, 104, 105]);
  });
});

describe("hidings in an analysis", () => {
  it("have an unknown date and reason when the public log has no entry", async () => {
    serve({ history: hide(history()) });
    const { events } = await runAnalyze("Lighthouse", "detailed", undefined, undefined, undefined, false, FAKE_API);
    const [hiding] = events.filter((e) => e.eventType === "revision_hidden");
    expect(facts(hiding)).toMatchObject({ hiding_date: "unknown", hiding_reason: "unknown" });
  });

  it("do not fail the run on a wiki without the log", async () => {
    serve({ history: hide(history()) });
    const { MediaWikiApiError } = await import("@refract-org/ingestion");
    vi.spyOn(MediaWikiClient.prototype, "fetchVisibilityLogs").mockRejectedValue(
      new MediaWikiApiError("badvalue", 'Unrecognized value for parameter "leaction"', FAKE_API),
    );
    const { events } = await runAnalyze("Lighthouse", "detailed", undefined, undefined, undefined, false, FAKE_API);
    expect(events.filter((e) => e.eventType === "revision_hidden")).toHaveLength(1);
  });
});

describe("cron after a revision is hidden", () => {
  let dir: string;
  let pages: string;
  const stored = () =>
    ["observations", "reports"].map((kind) => readFileSync(join(dir, kind, "Lighthouse.json"), "utf-8"));
  const cron = async () => (await runCron(pages, undefined, FAKE_API, dir)).reports[0];

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cron-hidden-"));
    pages = join(dir, "pages.txt");
    writeFileSync(pages, "Lighthouse\n");
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2024-01-03T12:00:00Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  });

  it("reports the hiding once, forgets the words, and does not skip the edits that follow", async () => {
    const upTo = (n: number) => history().slice(0, n);
    // The first run looks back a day; seed it so its window holds the edit that is later hidden.
    serve({ history: upTo(3) });
    await runCron(pages, 48, FAKE_API, dir);
    expect(stored().join()).toContain("Harbour Lane");

    vi.setSystemTime(new Date("2024-01-09T12:00:00Z"));
    serve({ history: hide(upTo(3)), visibilityLog: { Lighthouse: [entry()] } });
    expect(await cron()).toMatchObject({ eventsNew: 1 });
    expect(stored().join()).not.toContain("Harbour Lane");
    expect(await cron()).toMatchObject({ eventsNew: 0, eventsResolved: 0 });

    // Edits 104 and 105 are dated before the hiding was logged. A window anchored on the log entry would miss them.
    serve({ history: hide(history()), visibilityLog: { Lighthouse: [entry()] } });
    await cron();
    expect(stored()[0]).toContain("1872");
  });
});
