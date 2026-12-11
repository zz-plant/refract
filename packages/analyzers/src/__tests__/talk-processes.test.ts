import { describe, expect, it } from "vitest";
import { type ProcessEdit, parseCloseOutcome, summaryProcesses, talkProcesses } from "../talk-processes.js";

describe("parseCloseOutcome", () => {
  it("reads the standard close results", () => {
    expect(parseCloseOutcome("/* RfC on lead */ Closing RfC: no consensus")).toBe("no consensus");
    expect(parseCloseOutcome("/* Requested move */ Closing RM: moved", true)).toBe("moved");
    expect(parseCloseOutcome("/* Requested move */ Closed as not moved", true)).toBe("not moved");
    expect(parseCloseOutcome("/* RfC on lead */ Closing discussion: consensus to include")).toBe("consensus");
    expect(parseCloseOutcome("/* RfC on lead */ Closed, withdrawn by proposer")).toBe("withdrawn");
  });

  it("reads keep as not moved, and moved as a result, only for a move request", () => {
    expect(parseCloseOutcome("closed: keep", true)).toBe("not moved");
    expect(parseCloseOutcome("closed: keep")).toBeUndefined();
    expect(parseCloseOutcome("closed, moved")).toBeUndefined();
    expect(parseCloseOutcome("closing, comment")).toBeUndefined();
  });

  it("reads keep past a section heading that names the move request", () => {
    expect(parseCloseOutcome("/* Requested move 3 June 2022 */ Closed: keep", true)).toBe("not moved");
    expect(summaryProcesses("/* Requested move 3 June 2022 */ Closed: keep")).toEqual({
      processes: ["move", "closed"],
      closeOutcome: "not moved",
    });
    // A "moved" in the closing text itself still outweighs "keep".
    expect(parseCloseOutcome("/* Requested move */ closed: keep, then moved the redirect", true)).toBe("moved");
  });
});

describe("summaryProcesses", () => {
  it("names requests for comment, move requests and closes", () => {
    expect(summaryProcesses("/* RfC: Far-left in the lead? */ closing")).toEqual({ processes: ["rfc", "closed"] });
    expect(summaryProcesses("/* Requested move 3 June 2022 */ Closing discussion (using rmCloser)")).toEqual({
      processes: ["move", "closed"],
    });
    expect(summaryProcesses("/* Lead */ start an RM")).toEqual({ processes: ["move"] });
    expect(summaryProcesses("/* RfC on lead */ Closing RfC: no consensus")).toEqual({
      processes: ["rfc", "closed"],
      closeOutcome: "no consensus",
    });
  });

  it("doesn't read lower-case rm as a move request, or a close with nothing to close", () => {
    expect(summaryProcesses("/* Lead */ rm duplicate")).toEqual({ processes: [] });
    expect(summaryProcesses("/* Lead */ close paren")).toEqual({ processes: [] });
  });
});

describe("talkProcesses", () => {
  const e = (revId: number, timestamp: string, section: string, processes?: ProcessEdit["processes"]): ProcessEdit => ({
    revId,
    timestamp,
    section,
    ...(processes ? { processes } : {}),
  });
  const edits = [
    e(1, "2018-04-04T00:00:00Z", 'RfC: on "implement" in the first sentence', ["rfc"]),
    e(2, "2018-04-10T00:00:00Z", 'RfC: on "implement" in the first sentence'),
    e(3, "2018-05-02T00:00:00Z", 'RfC: on "implement" in the first sentence', ["closed"]),
    e(4, "2006-04-28T00:00:00Z", "SomeUser RfC", ["rfc"]),
    e(5, "2015-01-29T00:00:00Z", "Requested move 28 January 2015", ["move"]),
    e(6, "2016-01-01T00:00:00Z", "Lead", ["rfc"]),
    e(7, "2019-06-01T00:00:00Z", "Lead", ["rfc"]),
    e(8, "2020-01-01T00:00:00Z", "Ordinary thread"),
  ];
  const keepHeading = (h: string) => /first sentence|^requested move|^lead$/i.test(h);
  const spans = talkProcesses(edits, { keepHeading });

  it("gives one span per discussion that named a request for comment or a move request, oldest first", () => {
    expect(spans.map((s) => [s.kind, s.opened.slice(0, 10)])).toEqual([
      ["rfc", "2006-04-28"],
      ["move", "2015-01-29"],
      ["rfc", "2016-01-01"],
      ["rfc", "2018-04-04"],
      ["rfc", "2019-06-01"],
    ]);
  });

  it("dates the close by the first edit that says so and links the latest edit", () => {
    const s = spans.find((x) => x.opened.startsWith("2018"));
    expect(s).toMatchObject({ closed: "2018-05-02T00:00:00Z", edits: 3, revId: 3 });
  });

  it("keeps a heading only when keepHeading accepts it, and none by default", () => {
    expect(spans.find((x) => x.opened.startsWith("2006"))?.heading).toBeNull();
    expect(spans.find((x) => x.kind === "move")?.heading).toBe("Requested move 28 January 2015");
    expect(talkProcesses(edits).every((s) => s.heading === null)).toBe(true);
  });

  it("splits a heading reused years apart into two discussions, at the gap given", () => {
    expect(spans.filter((x) => x.heading === "Lead")).toHaveLength(2);
    const joined = talkProcesses(edits, { keepHeading, gapDays: 2000 }).filter((x) => x.heading === "Lead");
    expect(joined).toHaveLength(1);
    expect(joined[0].edits).toBe(2);
  });

  it("counts distinct editors and keeps the latest stated result", () => {
    const [span] = talkProcesses([
      { revId: 1, timestamp: "2024-05-01T10:00:00Z", section: "RfC on lead", processes: ["rfc"], actor: 0 },
      { revId: 2, timestamp: "2024-05-02T10:00:00Z", section: "RfC on lead", actor: 1 },
      { revId: 3, timestamp: "2024-05-03T10:00:00Z", section: "rfc on lead ", actor: 0 },
      {
        revId: 4,
        timestamp: "2024-05-10T10:00:00Z",
        section: "RfC on lead",
        processes: ["rfc", "closed"],
        closeOutcome: "no consensus",
        actor: 2,
      },
    ]);
    expect(span).toMatchObject({ kind: "rfc", edits: 4, actors: 3, outcome: "no consensus", revId: 4 });
    expect(talkProcesses(edits)[0]).not.toHaveProperty("actors");
  });
});
