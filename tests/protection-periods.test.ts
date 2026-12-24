import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type ProtectionPeriodEntry,
  protectionAt,
  protectionPeriods,
} from "../packages/analyzers/src/protection-periods.js";
import { protectionExpiry, protectionLevel } from "../packages/ingestion/src/protection-log.js";

// Zionism's whole protection log as English Wikipedia's API gave it, read the
// way fetchProtectionLogs reads each entry, then into periods. The fixture's
// _source says where it came from.

interface RawEntry {
  timestamp: string;
  action: string;
  comment: string;
  params?: { details?: { type?: string; level?: string; expiry?: string }[]; description?: string };
}

const raw: RawEntry[] = JSON.parse(
  readFileSync(join(import.meta.dirname, "fixtures/zionism-protection-log.json"), "utf-8"),
).logevents;

const entries: ProtectionPeriodEntry[] = raw.map((e) => {
  const read = { comment: e.comment, details: e.params?.details, description: e.params?.description };
  const level = protectionLevel(read);
  const expiry = level ? protectionExpiry(read) : undefined;
  return {
    timestamp: e.timestamp,
    action: e.action,
    ...(level ? { level } : {}),
    ...(expiry !== undefined ? { expiry } : {}),
  };
});

const periods = protectionPeriods(entries);

describe("Zionism's protection log, read into periods", () => {
  it("May 2013: full protection ends on 20 May, its own expiry, not with the move protection's indefinite", () => {
    expect(periods).toContainEqual(
      expect.objectContaining({ from: "2013-05-13T10:53:54Z", until: "2013-05-20T10:53:00.000Z", level: "full" }),
    );
    expect(protectionAt(periods, "2013-06-01T00:00:00Z")).toBeNull();
    expect(protectionAt(periods, "2013-06-20T16:33:37Z")?.level).toBe("semi");
  });

  it("gives the whole history, oldest first", () => {
    expect(periods.map((p) => [p.from, p.until, p.level])).toEqual([
      ["2006-07-04T07:49:56Z", "2006-07-09T17:41:21Z", "semi"],
      ["2006-08-09T15:03:42Z", "2006-08-22T22:53:50Z", "semi"],
      ["2006-08-31T03:30:40Z", "2006-09-20T23:11:00Z", "semi"],
      ["2006-12-20T05:09:37Z", "2007-09-17T21:38:26Z", "semi"],
      ["2007-09-17T21:38:26Z", "2007-09-24T21:38:00.000Z", "full"],
      ["2010-04-21T21:51:32Z", "2010-04-21T23:58:04Z", "semi"],
      ["2011-02-25T15:50:49Z", "2013-05-13T10:53:54Z", "semi"],
      ["2013-05-13T10:53:54Z", "2013-05-20T10:53:00.000Z", "full"],
      ["2013-06-20T16:33:37Z", "2017-02-08T13:22:50Z", "semi"],
      ["2017-02-08T13:22:50Z", "2024-07-11T04:39:19Z", "extended"],
      ["2024-07-11T04:39:19Z", "2024-07-14T16:31:06Z", "full"],
      ["2024-07-14T16:31:06Z", "2024-09-16T23:01:52Z", "extended"],
      ["2024-09-16T23:01:52Z", "2024-09-17T12:29:19Z", "full"],
      ["2024-09-17T12:29:19Z", "2024-10-09T18:57:58Z", "extended"],
      ["2024-10-09T18:57:58Z", "2024-10-11T18:57:58.000Z", "full"],
      ["2024-10-11T19:00:28Z", "2024-10-11T19:01:22Z", "extended"],
      ["2024-10-11T19:01:22Z", null, "extended"],
    ]);
  });

  it("marks the periods whose entries gave no expiry", () => {
    expect(periods.filter((p) => p.expiryUnknown).map((p) => p.from)).toEqual([
      "2006-07-04T07:49:56Z",
      "2006-08-09T15:03:42Z",
      "2006-08-31T03:30:40Z",
      "2006-12-20T05:09:37Z",
    ]);
  });
});
