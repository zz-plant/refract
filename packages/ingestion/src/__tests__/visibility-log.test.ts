import { afterEach, describe, expect, it } from "vitest";
import { FAKE_API, installFakeMediaWiki } from "../../../../tests/support/fake-mediawiki.js";
import { MediaWikiClient } from "../mediawiki-client.js";
import { visibilityLogEvent } from "../visibility-log.js";
import { revisionsFromDumpStream } from "../xml-dump-source.js";

let restore: (() => void) | undefined;
afterEach(() => {
  restore?.();
  restore = undefined;
});

const client = () => new MediaWikiClient({ apiUrl: FAKE_API, minDelayMs: 0 });
const shown = { bitmask: 0, content: false, comment: false, user: false, restricted: false };

describe("fetchVisibilityLogs", () => {
  it("reads which revisions an entry changed, which parts, when and why, and never who", async () => {
    restore = installFakeMediaWiki({
      visibilityLog: {
        Earth: [
          {
            logid: 7,
            timestamp: "2024-02-01T00:00:00Z",
            comment: "[[WP:RD1|RD1]]: Violations of copyright policy",
            user: "SomeAdmin",
            params: {
              type: "revision",
              ids: ["1001", 1002],
              old: shown,
              new: { ...shown, bitmask: 3, content: true, comment: true },
            },
          },
        ],
      },
    });
    const logs = await client().fetchVisibilityLogs("Earth");
    expect(logs).toEqual([
      {
        logId: 7,
        timestamp: "2024-02-01T00:00:00Z",
        reason: "[[WP:RD1|RD1]]: Violations of copyright policy",
        revisionIds: [1001, 1002],
        before: [],
        after: ["text", "summary"],
      },
    ]);
    expect(JSON.stringify(logs)).not.toContain("SomeAdmin");
  });

  it("does not ask the wiki for the administrator's name", async () => {
    const { fakeMediaWikiStats } = await import("../../../../tests/support/fake-mediawiki.js");
    restore = installFakeMediaWiki();
    await client().fetchVisibilityLogs("Earth");
    expect(fakeMediaWikiStats.requests[0].searchParams.get("leprop")).toBe("ids|type|timestamp|comment|details");
  });
});

describe("visibilityLogEvent", () => {
  const entry = { logid: 1, timestamp: "2024-01-01T00:00:00Z" };

  it("reads an entry that gives only the bitmask", () => {
    const event = visibilityLogEvent({
      ...entry,
      comment: "",
      params: { type: "revision", ids: [5], old: { bitmask: 1 }, new: { bitmask: 5 } },
    });
    expect(event).toMatchObject({ before: ["text"], after: ["text", "editor"], reason: "" });
  });

  it("leaves the reason off when the log hides it", () => {
    const event = visibilityLogEvent({
      ...entry,
      commenthidden: true,
      params: { type: "revision", ids: [5], old: shown, new: { bitmask: 1 } },
    });
    expect(event).toBeDefined();
    expect(event && "reason" in event).toBe(false);
  });

  it("skips an entry whose details are hidden, and one about something other than a live revision", () => {
    expect(visibilityLogEvent(entry)).toBeUndefined();
    expect(
      visibilityLogEvent({ ...entry, params: { type: "archive", ids: [5], new: { bitmask: 1 } } }),
    ).toBeUndefined();
  });
});

describe("hidden parts of a revision", () => {
  const history = [
    { revid: 1, timestamp: "2024-01-01T00:00:00Z", content: "One." },
    {
      revid: 2,
      timestamp: "2024-01-02T00:00:00Z",
      content: "Two.",
      hidden: ["text" as const, "summary" as const, "editor" as const],
    },
  ];

  it("are named alike by a text request and a metadata request", async () => {
    restore = installFakeMediaWiki({ history });
    const [first, second] = await client().fetchRevisions("Earth", { direction: "newer" });
    expect("hidden" in first).toBe(false);
    expect(second).toMatchObject({ hidden: ["text", "summary", "editor"], contentAvailable: false, content: "" });
    expect(second.user).toBeUndefined();
    const metadata = await client().fetchRevisionMetadata("Earth", { direction: "newer" });
    expect(metadata.map((m) => m.hidden)).toEqual([undefined, ["text", "summary", "editor"]]);
  });

  it("are read from an XML dump's deleted attributes", async () => {
    async function* dump() {
      yield `<mediawiki><page><title>Earth</title><id>1</id>
        <revision><id>2</id><timestamp>2024-01-02T00:00:00Z</timestamp>
        <contributor deleted="deleted" /><comment deleted="deleted" /><text bytes="4" deleted="deleted" /></revision>
        <revision><id>3</id><parentid>2</parentid><timestamp>2024-01-03T00:00:00Z</timestamp>
        <contributor><username>A</username></contributor><comment>about &lt;comment deleted=</comment><text>Three.</text></revision>
        </page></mediawiki>`;
    }
    const revisions = [];
    for await (const rev of revisionsFromDumpStream(dump(), "Earth")) revisions.push(rev);
    expect(revisions.map((r) => r.hidden)).toEqual([["text", "summary", "editor"], undefined]);
  });
});
