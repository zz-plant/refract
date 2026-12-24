import { describe, expect, it } from "vitest";
import { type ProtectionPeriodEntry, protectionAt, protectionPeriods } from "../protection-periods.js";

/**
 * Zionism's protection log from 2011 to 2013, as English Wikipedia's API
 * returned it on 2026-12-09, read by `fetchProtectionLogs` into a level and an
 * expiry. Newest first, as the API lists it.
 */
const ZIONISM_2011_2013: ProtectionPeriodEntry[] = [
  { timestamp: "2013-06-20T16:33:37Z", action: "modify", level: "semi", expiry: null },
  { timestamp: "2013-05-13T10:53:54Z", action: "modify", level: "full", expiry: "2013-05-20T10:53:00.000Z" },
  { timestamp: "2011-02-25T15:50:49Z", action: "modify", level: "semi", expiry: null },
];

const bare = (entries: readonly ProtectionPeriodEntry[]) =>
  protectionPeriods(entries).map(({ from, until, level }) => ({ from, until, level }));

describe("protectionPeriods", () => {
  it("ends a temporary protection at its expiry and leaves the gap before the next entry unprotected", () => {
    expect(bare(ZIONISM_2011_2013)).toEqual([
      { from: "2011-02-25T15:50:49Z", until: "2013-05-13T10:53:54Z", level: "semi" },
      { from: "2013-05-13T10:53:54Z", until: "2013-05-20T10:53:00.000Z", level: "full" },
      { from: "2013-06-20T16:33:37Z", until: null, level: "semi" },
    ]);
    const periods = protectionPeriods(ZIONISM_2011_2013);
    expect(protectionAt(periods, "2013-05-15T00:00:00Z")?.level).toBe("full");
    expect(protectionAt(periods, "2013-06-01T00:00:00Z")).toBeNull();
    expect(protectionAt(periods, "2013-06-20T16:33:37Z")?.level).toBe("semi");
    expect(protectionAt(periods, "2010-01-01T00:00:00Z")).toBeNull();
  });

  it("gives the same periods whatever order the entries come in", () => {
    expect(bare([...ZIONISM_2011_2013].reverse())).toEqual(bare(ZIONISM_2011_2013));
  });

  it("names the entry that set each period", () => {
    const periods = protectionPeriods(ZIONISM_2011_2013);
    expect(periods.map((p) => p.entry)).toEqual([2, 1, 0]);
  });

  it("ends protection at a change that keeps only move protection, and at an unprotection", () => {
    const entries: ProtectionPeriodEntry[] = [
      { timestamp: "2010-04-21T21:51:32Z", action: "modify", level: "semi", expiry: null },
      { timestamp: "2010-04-21T23:58:04Z", action: "modify" },
      { timestamp: "2011-02-25T15:50:49Z", action: "modify", level: "semi", expiry: null },
      { timestamp: "2012-01-01T00:00:00Z", action: "unprotect" },
    ];
    expect(bare(entries)).toEqual([
      { from: "2010-04-21T21:51:32Z", until: "2010-04-21T23:58:04Z", level: "semi" },
      { from: "2011-02-25T15:50:49Z", until: "2012-01-01T00:00:00Z", level: "semi" },
    ]);
  });

  it("marks a period whose entry gave no expiry", () => {
    const entries: ProtectionPeriodEntry[] = [
      { timestamp: "2006-07-04T07:49:56Z", action: "protect", level: "semi" },
      { timestamp: "2006-07-09T17:41:21Z", action: "unprotect" },
    ];
    expect(protectionPeriods(entries)).toEqual([
      { from: "2006-07-04T07:49:56Z", until: "2006-07-09T17:41:21Z", level: "semi", expiryUnknown: true, entry: 0 },
    ]);
  });

  it("does not lengthen a protection that had already expired", () => {
    const entries: ProtectionPeriodEntry[] = [
      { timestamp: "2020-01-01T00:00:00Z", action: "protect", level: "full", expiry: "2020-01-08T00:00:00.000Z" },
      { timestamp: "2020-02-01T00:00:00Z", action: "unprotect" },
    ];
    expect(bare(entries)).toEqual([{ from: "2020-01-01T00:00:00Z", until: "2020-01-08T00:00:00.000Z", level: "full" }]);
  });

  it("leaves out a protection replaced the same second, and skips move_prot", () => {
    const entries: ProtectionPeriodEntry[] = [
      { timestamp: "2020-01-01T00:00:00Z", action: "modify", level: "semi", expiry: null },
      { timestamp: "2020-01-01T00:00:00Z", action: "modify", level: "full", expiry: null },
      { timestamp: "2020-03-01T00:00:00Z", action: "move_prot" },
    ];
    expect(bare(entries)).toEqual([{ from: "2020-01-01T00:00:00Z", until: null, level: "full" }]);
  });
});
