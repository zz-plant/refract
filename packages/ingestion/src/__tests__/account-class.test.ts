import { afterEach, describe, expect, it } from "vitest";
import { FAKE_API, fakeMediaWikiStats, installFakeMediaWiki } from "../../../../tests/support/fake-mediawiki.js";
import { describeLive } from "../../../../tests/support/live.js";
import { accountAgeAt, classifyListedUser, isIpAddress } from "../account-class.js";
import { MediaWikiClient } from "../mediawiki-client.js";

describe("isIpAddress", () => {
  it("knows an IPv4 or IPv6 address from a username", () => {
    expect(isIpAddress("192.0.2.17")).toBe(true);
    expect(isIpAddress("2001:DB8:0:0:0:0:0:1")).toBe(true);
    expect(isIpAddress("999.0.2.17")).toBe(false);
    expect(isIpAddress("~2026-62375-17")).toBe(false);
    expect(isIpAddress("Editor 1.0")).toBe(false);
  });
});

describe("accountAgeAt", () => {
  const registered = "2026-01-01T00:00:00Z";
  it("puts an edit in a coarse step of its account's age", () => {
    expect(accountAgeAt(registered, "2026-01-01T23:59:59Z")).toBe("under_a_day");
    expect(accountAgeAt(registered, "2026-01-02T00:00:00Z")).toBe("under_a_week");
    expect(accountAgeAt(registered, "2026-01-08T00:00:00Z")).toBe("under_a_month");
    expect(accountAgeAt(registered, "2026-01-31T00:00:00Z")).toBe("older");
  });

  it("gives no age when the recorded registration is after the edit", () => {
    expect(accountAgeAt("2006-01-01T00:00:00Z", "2004-05-01T00:00:00Z")).toBeUndefined();
    expect(accountAgeAt("not a date", "2004-05-01T00:00:00Z")).toBeUndefined();
  });
});

describe("classifyListedUser", () => {
  it("reads temporary, bot and registered accounts from their groups", () => {
    expect(
      classifyListedUser({ name: "~2026-1-1", registration: "2026-11-27T04:10:51Z", groups: ["*", "temp"] }),
    ).toEqual({
      actorClass: "temporary",
      registration: "2026-11-27T04:10:51Z",
    });
    expect(
      classifyListedUser({ name: "B", registration: "2010-10-20T17:01:19Z", groups: ["bot", "*", "user"] })?.actorClass,
    ).toBe("bot");
    expect(classifyListedUser({ name: "R", registration: null, groups: ["*", "user"] })).toEqual({
      actorClass: "registered",
    });
    expect(classifyListedUser({ name: "192.0.2.1", invalid: true })).toEqual({ actorClass: "ip" });
    expect(classifyListedUser({ name: "Gone", missing: true })).toBeUndefined();
  });
});

describe("MediaWikiClient.annotateAccountClasses", () => {
  let restore: (() => void) | undefined;
  afterEach(() => restore?.());

  const rev = (revId: number, user: string | undefined, timestamp: string) => ({
    revId,
    pageId: 1,
    pageTitle: "Bridge",
    timestamp,
    comment: "",
    content: "",
    size: 0,
    minor: false,
    ...(user ? { user } : {}),
  });

  it("classes each editor and ages its account at the edit, with no name added", async () => {
    restore = installFakeMediaWiki({
      users: {
        Newcomer: { registration: "2026-03-01T10:00:00Z" },
        Veteran: { registration: "2004-01-01T00:00:00Z" },
        Sweeper: { registration: "2010-10-20T17:01:19Z", groups: ["bot", "*", "user"] },
        "~2026-62375-17": { registration: "2026-02-27T00:00:00Z", groups: ["*", "temp"] },
        Founder: { registration: null },
      },
    });
    const client = new MediaWikiClient({ apiUrl: FAKE_API, minDelayMs: 0 });
    const out = await client.annotateAccountClasses([
      rev(1, "Newcomer", "2026-03-01T12:00:00Z"),
      rev(2, "Veteran", "2026-03-02T00:00:00Z"),
      rev(3, "Sweeper", "2026-03-03T00:00:00Z"),
      rev(4, "~2026-62375-17", "2026-03-04T00:00:00Z"),
      rev(5, "192.0.2.17", "2026-03-05T00:00:00Z"),
      rev(6, "Founder", "2026-03-06T00:00:00Z"),
      rev(7, "Departed", "2026-03-07T00:00:00Z"),
      rev(8, undefined, "2026-03-08T00:00:00Z"),
    ]);
    expect(out.map((r) => [r.revId, r.actorClass, r.accountAge])).toEqual([
      [1, "registered", "under_a_day"],
      [2, "registered", "older"],
      [3, "bot", "older"],
      [4, "temporary", "under_a_week"],
      [5, "ip", undefined],
      [6, "registered", undefined],
      [7, undefined, undefined],
      [8, undefined, undefined],
    ]);
    // The revisions keep their own fields; nothing else is added to them.
    expect(Object.keys(out[0]).sort()).toEqual(
      [
        "accountAge",
        "actorClass",
        "comment",
        "content",
        "minor",
        "pageId",
        "pageTitle",
        "revId",
        "size",
        "timestamp",
        "user",
      ].sort(),
    );
  });

  it("asks list=users for registration and groups only, 50 names a request, and never for an IP", async () => {
    restore = installFakeMediaWiki({});
    const client = new MediaWikiClient({ apiUrl: FAKE_API, minDelayMs: 0 });
    const revisions = Array.from({ length: 60 }, (_, i) => rev(i + 1, `Editor${i}`, "2026-03-01T00:00:00Z"));
    revisions.push(rev(61, "192.0.2.17", "2026-03-01T00:00:00Z"));
    await client.annotateAccountClasses(revisions);

    const requests = fakeMediaWikiStats.requests;
    expect(requests).toHaveLength(2);
    for (const url of requests) {
      expect(url.searchParams.get("list")).toBe("users");
      expect(url.searchParams.get("usprop")).toBe("registration|groups");
      expect(url.searchParams.get("ususers")).not.toContain("192.0.2.17");
      // Nothing about an account's activity: no edit count, no contributions.
      expect(url.href).not.toMatch(/editcount|usercontribs|uclimit/);
    }
    expect(requests.map((u) => (u.searchParams.get("ususers") ?? "").split("|").length)).toEqual([50, 10]);
  });

  it("reads the anon and temp flags a revision carries", async () => {
    restore = installFakeMediaWiki({
      history: [
        { revid: 1, timestamp: "2026-03-01T00:00:00Z", content: "a", user: "192.0.2.17", anon: true },
        { revid: 2, timestamp: "2026-03-02T00:00:00Z", content: "b", user: "~2026-1-2", temp: true },
        { revid: 3, timestamp: "2026-03-03T00:00:00Z", content: "c", user: "Named" },
      ],
    });
    const client = new MediaWikiClient({ apiUrl: FAKE_API, minDelayMs: 0 });
    const revisions = await client.fetchRevisions("Bridge", { direction: "newer" });
    expect(revisions.map((r) => r.actorClass)).toEqual(["ip", "temporary", undefined]);
  });
});

describeLive("Account classes: MediaWiki response contract", () => {
  it("reads temporary, bot, registered, IP and missing accounts from list=users", { timeout: 60000 }, async () => {
    const client = new MediaWikiClient({ minDelayMs: 200 });
    // A recent logged-out edit on English Wikipedia is a temporary account's.
    const response = await fetch(
      "https://en.wikipedia.org/w/api.php?action=query&list=recentchanges&rcprop=user|ids|timestamp|flags&rcshow=anon&rctype=edit&rclimit=1&format=json&formatversion=2",
      { headers: { "User-Agent": "refract-contract-test/1.0 (https://github.com/zz-plant/refract)" } },
    );
    const recent = (
      (await response.json()) as {
        query: { recentchanges: Array<{ revid: number; user: string; temp?: boolean; timestamp: string }> };
      }
    ).query.recentchanges[0];
    expect(recent.temp).toBe(true);

    const [revision] = await client.fetchRevisionsByIds([recent.revid]);
    expect(revision.actorClass).toBe("temporary");

    const at = "2026-01-01T00:00:00Z";
    const out = await client.annotateAccountClasses([
      { ...revision },
      {
        revId: 1,
        pageId: 1,
        pageTitle: "x",
        timestamp: at,
        comment: "",
        content: "",
        size: 0,
        minor: false,
        user: "ClueBot NG",
      },
      {
        revId: 2,
        pageId: 1,
        pageTitle: "x",
        timestamp: at,
        comment: "",
        content: "",
        size: 0,
        minor: false,
        user: "Jimbo Wales",
      },
      {
        revId: 3,
        pageId: 1,
        pageTitle: "x",
        timestamp: at,
        comment: "",
        content: "",
        size: 0,
        minor: false,
        user: "192.0.2.1",
      },
      {
        revId: 4,
        pageId: 1,
        pageTitle: "x",
        timestamp: at,
        comment: "",
        content: "",
        size: 0,
        minor: false,
        user: "No such user zz9 refract",
      },
    ]);
    expect(out[0].actorClass).toBe("temporary");
    expect(out[0].accountAge).toMatch(/^under_a_(day|week|month)$|^older$/);
    expect(out.slice(1).map((r) => [r.actorClass, r.accountAge])).toEqual([
      ["bot", "older"],
      ["registered", "older"],
      ["ip", undefined],
      [undefined, undefined],
    ]);
  });
});
