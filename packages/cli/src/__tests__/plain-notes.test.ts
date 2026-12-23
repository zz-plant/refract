import { claimHistory } from "@refract-org/analyzers";
import type { Revision } from "@refract-org/evidence-graph";
import { describe, expect, it } from "vitest";
import { fieldHistory } from "../commands/field.js";
import { describeCoverage, formatCoverage } from "../coverage.js";
import { plainNote } from "../plain-notes.js";

const revision = (revId: number, over: Partial<Revision> = {}): Revision => ({
  revId,
  pageId: 1,
  pageTitle: "Library",
  timestamp: `2030-01-0${revId}T00:00:00Z`,
  comment: "",
  content: "The library is open until six.",
  size: 30,
  minor: false,
  ...over,
});

describe("plainNote", () => {
  it("rewords every coverage note for print and leaves the data as it was", () => {
    const coverage = describeCoverage(
      [revision(1), revision(2), revision(3, { parentId: 2, contentAvailable: false })],
      { limit: 5, since: "2030-01-01", toRevisionId: 9 },
      true,
    );
    expect(coverage.notes).toHaveLength(6);
    for (const note of coverage.notes) {
      expect(plainNote(note)).not.toBe(note);
      expect(formatCoverage(coverage)).not.toContain(note);
    }
    expect(coverage.notes[0]).toBe("Selection is limited to 5 revisions; it is not the entire history.");
    expect(formatCoverage(coverage)).toContain("This run read at most 5 revisions");
    expect(describeCoverage([]).notes.map(plainNote)).toEqual(["It takes at least two revisions to compare anything."]);
  });

  it("rewords every note on a passage's and a field's history", () => {
    const revisions = [revision(1), revision(2, { contentAvailable: false })];
    const notes = [
      ...(claimHistory(revisions, "open until six", { page: "Library" }).caveats ?? []),
      ...fieldHistory("Library", revisions, { param: "hours" }).caveats,
    ];
    expect(notes.length).toBeGreaterThanOrEqual(7);
    for (const note of notes) expect(plainNote(note)).not.toBe(note);
  });

  it("prints a note it doesn't know as it is", () => {
    expect(plainNote("Something new.")).toBe("Something new.");
  });
});
