import { describe, expect, it } from "vitest";
import { talkActivityAround, talkEdits } from "../talk-edits.js";
import { talkProcesses } from "../talk-processes.js";

let next = 1;
const rev = (comment: string, timestamp = "2022-06-01T00:00:00Z") => ({ revId: next++, timestamp, comment });
const sectionOf = (comment: string) => talkEdits([rev(comment)])[0]?.section;

describe("talkEdits", () => {
  it("keeps the revision, the time and the heading, and nothing about who made the edit", () => {
    const edit = { ...rev("/* Far-left in the lead? */ Reply to SomeEditor"), user: "SomeEditor" };
    expect(talkEdits([edit])).toEqual([
      { revId: edit.revId, timestamp: edit.timestamp, section: "Far-left in the lead?" },
    ]);
  });

  it("skips summaries that name no section", () => {
    expect(
      talkEdits([rev(""), rev("Archiving 2 discussions"), rev("/* */ x"), rev("/* Lead"), { revId: 1, timestamp: "" }]),
    ).toEqual([]);
  });

  it.each([
    "User:SomeEditor",
    "User talk:SomeEditor",
    "[[User:SomeEditor|SE]] and the lead",
    "[[Special:Contributions/SomeEditor|SE]]",
    "{{u|SomeEditor}} again",
    "192.0.2.44 and the lead",
    "Edits by SomeEditor",
    "Recent changes by someeditor",
    "Removal of text by SomeEditor",
    "Reply to SomeEditor",
    "Question for SomeEditor",
    "SomeEditor's edits",
    "SomeEditor’s recent edits by SomeEditor",
    "@SomeEditor: the lead",
    "Editor42",
    "What Editor42 wrote",
    "Sockpuppet SomeEditor",
    "Unsigned 04:35, 3 June 2022 (UTC)",
  ])("drops a heading that may name an editor: %s", (heading) => {
    expect(sectionOf(`/* ${heading} */ reply`)).toBeUndefined();
  });

  it.each([
    "Reply to the RfC on the lead",
    "Pluto's status",
    "Request for comment: wording",
    "Changes to the lead by consensus",
    "Lead (June 2022)",
    "Flight 370",
  ])("keeps a heading that only looks like it might: %s", (heading) => {
    expect(sectionOf(`/* ${heading} */ reply`)).toBe(heading);
  });

  it.each(["Survey", "Arbitrary break", "arbitrary section break 2", "Break (3)", "Threaded discussion", "Comments"])(
    "drops a subheading long discussions reuse: %s",
    (heading) => {
      expect(sectionOf(`/* ${heading} */ reply`)).toBeUndefined();
    },
  );

  it("names a request for comment, a requested move and a close, and doesn't take rm for a move", () => {
    const read = (comment: string) => {
      const [edit] = talkEdits([rev(comment)]);
      return [edit.processes, edit.closeOutcome];
    };
    expect(read("/* RfC: far-left in the lead? */ closing, no consensus")).toEqual([["rfc", "closed"], "no consensus"]);
    expect(read("/* Requested move 3 June 2022 */ Closing discussion: moved")).toEqual([["move", "closed"], "moved"]);
    expect(read("/* Lead */ start an RM")).toEqual([["move"], undefined]);
    expect(read("/* Lead */ rm duplicate")).toEqual([undefined, undefined]);
  });

  it("reads a heading as its anchor does: links as their text, without quotes", () => {
    expect(sectionOf("/* [[Dwarf planet|Dwarf]] ''status'' */")).toBe("Dwarf status");
    expect(sectionOf("/* [[:Category:Dwarf planets]] */")).toBe("Category:Dwarf planets");
  });

  it("gives edits oldest first, ready for talkProcesses", () => {
    const edits = talkEdits([
      rev("/* RfC on the lead */ closed: consensus", "2022-07-01T00:00:00Z"),
      rev("/* RfC on the lead */ new section", "2022-06-01T00:00:00Z"),
    ]);
    expect(edits.map((e) => e.timestamp.slice(0, 7))).toEqual(["2022-06", "2022-07"]);
    expect(talkProcesses(edits)).toMatchObject([{ kind: "rfc", edits: 2, outcome: "consensus" }]);
  });

  it("reads a long summary of near-matches quickly", () => {
    const started = performance.now();
    for (const text of ["a".repeat(100_000), "[[".repeat(50_000), "a's ".repeat(30_000), "reply to ".repeat(15_000)])
      talkEdits([rev(`/* ${text} */`)]);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe("talkActivityAround", () => {
  const at = "2022-06-15T12:00:00Z";
  const edits = talkEdits([
    rev("/* Lead */ one", "2022-06-01T00:00:00Z"),
    rev("/* Lead */ two", "2022-06-10T00:00:00Z"),
    rev("/* lead */ closing the RfC: consensus", "2022-06-20T00:00:00Z"),
    rev("/* Images */ x", "2022-06-14T00:00:00Z"),
    rev("/* Requested move */ x", "2022-06-16T00:00:00Z"),
    rev("/* Too early */ x", "2022-05-01T00:00:00Z"),
    rev("/* Too late */ x", "2022-06-30T00:00:00Z"),
  ]);

  it("groups the window's edits by section, most edited first, then latest", () => {
    expect(talkActivityAround(edits, at)).toEqual([
      {
        section: "lead",
        edits: 3,
        revId: edits.find((e) => e.section === "lead")?.revId,
        timestamp: "2022-06-20T00:00:00Z",
        processes: ["rfc", "closed"],
        closeOutcome: "consensus",
      },
      expect.objectContaining({ section: "Requested move", edits: 1, processes: ["move"] }),
      expect.objectContaining({ section: "Images", edits: 1 }),
    ]);
  });

  it("takes a narrower window, and gives the same answer whatever order the edits come in", () => {
    const near = talkActivityAround(edits, at, { beforeDays: 2, afterDays: 0 });
    expect(near.map((s) => s.section)).toEqual(["Images"]);
    expect(talkActivityAround([...edits].reverse(), at)).toEqual(talkActivityAround(edits, at));
  });

  it("gives nothing when nothing was edited, and refuses a moment or a window it can't read", () => {
    expect(talkActivityAround([], at)).toEqual([]);
    expect(() => talkActivityAround(edits, "June")).toThrow(RangeError);
    expect(() => talkActivityAround(edits, at, { beforeDays: -1 })).toThrow(RangeError);
  });
});
