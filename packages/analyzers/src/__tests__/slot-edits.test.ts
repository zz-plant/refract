import { describe, expect, it } from "vitest";
import { editStretches, type SlotRead, type SlotRevision, slotEdits, undoneSlotChanges } from "../slot-edits.js";

/**
 * A 2024 week of back-and-forth on a first sentence: actor 2's change is
 * undone by actor 1, actor 3's holds, an IP's is undone by actor 3, and actor
 * 2's next holds. Actor 5's 2025 edit leaves the sentence alone. Revisions 2
 * and 5 are the ones whose state was undone.
 */
const history: SlotRevision<"ip">[] = [
  { revId: 1, timestamp: "2020-01-01T10:00:00Z", actor: 1 },
  { revId: 2, timestamp: "2024-03-01T10:00:00Z", actor: 2 },
  { revId: 3, timestamp: "2024-03-01T12:00:00Z", actor: 1 },
  { revId: 4, timestamp: "2024-03-03T10:00:00Z", actor: 3 },
  { revId: 5, timestamp: "2024-03-05T10:00:00Z", actor: 4, actorKind: "ip" },
  { revId: 6, timestamp: "2024-03-05T11:00:00Z", actor: 3 },
  { revId: 7, timestamp: "2024-03-08T10:00:00Z", actor: 2 },
  { revId: 8, timestamp: "2025-01-01T10:00:00Z", actor: 5 },
];
const values = ["X", "Y", "X", "Z", "W", "Z", "V", "V"];
const reads: SlotRead<string>[] = values.map((v, i) => ({ revId: i + 1, value: `Testism is ${v}.` }));
const reverted = new Set([2, 5]);

describe("slotEdits", () => {
  it("tells each change, each undo and each put-back apart", () => {
    const { edits, restores } = slotEdits(reads, history, reverted);
    expect(edits.map((e) => [e.revId, e.undone])).toEqual([
      [2, true],
      [4, false],
      [5, true],
      [7, false],
    ]);
    expect(restores.map((r) => r.revId)).toEqual([3, 6]);
    expect(edits[2]).toEqual({
      revId: 5,
      timestamp: "2024-03-05T10:00:00Z",
      undone: true,
      actor: 4,
      actorKind: "ip",
      parent: 4,
    });
  });

  it("passes over missing revisions and redirects, and keeps the parent from the history", () => {
    const withGap: SlotRead<string>[] = [
      { revId: 1, value: "A." },
      { revId: 2, value: null, missing: true },
      { revId: 3, value: "B.", redirect: true },
      { revId: 4, value: "C." },
    ];
    const h = [1, 2, 3, 4].map((revId) => ({ revId, timestamp: `2024-01-0${revId}T00:00:00Z` }));
    const { edits } = slotEdits(withGap, h, new Set());
    expect(edits).toEqual([{ revId: 4, timestamp: "2024-01-04T00:00:00Z", undone: false, parent: 3 }]);
  });

  it("counts a value going to null and back as changes, and two nulls as the same", () => {
    const r: SlotRead<string>[] = [
      { revId: 1, value: "A." },
      { revId: 2, value: null },
      { revId: 3, value: null },
      { revId: 4, value: "A." },
    ];
    const h = [1, 2, 3, 4].map((revId) => ({ revId, timestamp: `2024-01-0${revId}T00:00:00Z` }));
    const { edits, restores } = slotEdits(r, h, new Set([2, 3]));
    expect(edits.map((e) => e.revId)).toEqual([2]);
    expect(restores.map((e) => e.revId)).toEqual([4]);
  });

  it("compares with `same` when given one", () => {
    const r: SlotRead<string>[] = [
      { revId: 1, value: "A  is b." },
      { revId: 2, value: "A is b." },
    ];
    const h = [1, 2].map((revId) => ({ revId, timestamp: `2024-01-0${revId}T00:00:00Z` }));
    const squash = (s: string) => s.replace(/\s+/g, " ");
    expect(slotEdits(r, h, new Set()).edits).toHaveLength(1);
    expect(slotEdits(r, h, new Set(), { same: (a, b) => squash(a) === squash(b) }).edits).toHaveLength(0);
  });
});

describe("editStretches", () => {
  it("groups close edits, keeps stretches with enough edits and an undo, and adds their restores", () => {
    const { edits, restores } = slotEdits(reads, history, reverted);
    const stretches = editStretches(edits, restores, { gapDays: 7, minEdits: 3 });
    expect(stretches).toHaveLength(1);
    expect(stretches[0].edits.map((e) => e.revId)).toEqual([2, 4, 5, 7]);
    expect(stretches[0].restores.map((e) => e.revId)).toEqual([3, 6]);
  });

  it("drops a stretch with too few edits or no undo, unless asked not to require one", () => {
    const e = (day: number, undone = false) => ({
      timestamp: `2024-01-${String(day).padStart(2, "0")}T00:00:00Z`,
      undone,
    });
    const quiet = [e(1), e(2), e(3)];
    expect(editStretches(quiet, [], { gapDays: 7, minEdits: 3 })).toHaveLength(0);
    expect(editStretches(quiet, [], { gapDays: 7, minEdits: 3, requireUndone: false })).toHaveLength(1);
    expect(editStretches([e(1, true), e(2)], [], { gapDays: 7, minEdits: 3 })).toHaveLength(0);
    // Ten days apart: three stretches of one edit each, and only the first has an undo.
    const apart = [e(1, true), e(11), e(21)];
    expect(editStretches(apart, [], { gapDays: 7, minEdits: 1 })).toHaveLength(1);
    expect(editStretches(apart, [], { gapDays: 7, minEdits: 1, requireUndone: false })).toHaveLength(3);
  });

  it("takes a restore only between a stretch's first edit and restoreDays past its last", () => {
    const at = (iso: string, undone = true) => ({ timestamp: iso, undone });
    const edits = [at("2024-01-01T00:00:00Z"), at("2024-01-02T00:00:00Z"), at("2024-01-03T00:00:00Z")];
    const restores = [
      at("2023-12-31T23:00:00Z", false),
      at("2024-01-05T00:00:00Z", false),
      at("2024-01-05T00:00:01Z", false),
    ];
    expect(editStretches(edits, restores, { gapDays: 7, minEdits: 3 })[0].restores).toEqual([restores[1]]);
    expect(editStretches(edits, restores, { gapDays: 7, minEdits: 3, restoreDays: 3 })[0].restores).toHaveLength(2);
  });
});

describe("undoneSlotChanges", () => {
  const c = (id: string, timestamp: string, before: string | null, after: string | null) => ({
    id,
    timestamp,
    before,
    after,
  });
  const letters = (v: string | null) =>
    String(v ?? "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "");

  it("marks a change and its undo when the slot is back within the window", () => {
    const changes = [
      c("a", "2024-01-01T00:00:00Z", "One.", "Two."),
      c("b", "2024-01-02T00:00:00Z", "Two.", "One."),
      c("d", "2024-02-01T00:00:00Z", "One.", "Three."),
    ];
    expect([...undoneSlotChanges(changes)]).toEqual(["a", "b"]);
  });

  it("leaves a change alone when the slot comes back after the window", () => {
    const changes = [c("a", "2024-01-01T00:00:00Z", "One.", "Two."), c("b", "2024-01-03T00:00:01Z", "Two.", "One.")];
    expect(undoneSlotChanges(changes).size).toBe(0);
    expect(undoneSlotChanges(changes, { hours: 49 }).size).toBe(2);
  });

  it("takes the latest put-back and every change between", () => {
    const changes = [
      c("a", "2024-01-01T00:00:00Z", "One.", "Two."),
      c("b", "2024-01-01T01:00:00Z", "Two.", "One."),
      c("d", "2024-01-01T02:00:00Z", "One.", "Three."),
      c("e", "2024-01-01T03:00:00Z", "Three.", "One."),
    ];
    expect([...undoneSlotChanges(changes)].sort()).toEqual(["a", "b", "d", "e"]);
  });

  it("compares by key: a reintroduction can undo a removal, and a formatting change undoes nothing", () => {
    const changes = [
      c("a", "2024-01-01T00:00:00Z", "One, two.", null),
      c("b", "2024-01-01T05:00:00Z", null, "One two"),
      c("d", "2024-02-01T00:00:00Z", "One two", "one, two."),
    ];
    expect(undoneSlotChanges(changes).size).toBe(0);
    expect([...undoneSlotChanges(changes, { key: letters })]).toEqual(["a", "b"]);
  });
});
