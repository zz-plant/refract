import type { EvidenceEvent } from "@refract-org/evidence-graph";
import { describe, expect, it } from "vitest";
import { agreement, byEdit, changedWords, overlap, type Token, toWords } from "../benchmark-wikiwho.js";

const token = (str: string, o_rev_id: number, out: number[] = []): Token => ({ str, o_rev_id, out });
const event = (toRevisionId: number, before: string, after: string, eventType = "sentence_modified") =>
  ({ eventType, fromRevisionId: toRevisionId - 1, toRevisionId, before, after }) as EvidenceEvent;
const added = ({ o_rev_id }: Token) => o_rev_id;

describe("the WikiWho comparison", () => {
  it("counts words, not markup", () => {
    expect(toWords("[[Bitcoin|BTC]]'s price: 1,000 {{en}}")).toEqual([
      "bitcoin",
      "btc",
      "s",
      "price",
      "1",
      "000",
      "en",
    ]);
  });

  it("counts a repeated word as often as both sides have it", () => {
    const words = byEdit([token("a", 1), token("a", 1), token("b", 1)], added).get(1);
    expect(words).toEqual(
      new Map([
        ["a", 2],
        ["b", 1],
      ]),
    );
    expect(overlap(words as Map<string, number>, new Map([["a", 5]]))).toBe(2);
  });

  it("takes only the changed words of an event, and skips the copy of the whole section", () => {
    const events = [event(2, "open until six", "open until eight"), event(2, "x", "x y z", "section_reorganized")];
    expect([...changedWords(events, "add").keys()]).toEqual(["eight"]);
    expect([...changedWords(events, "del").keys()]).toEqual(["six"]);
  });

  it("agrees only when both name the same edit", () => {
    const wikiwho = byEdit([token("eight", 2), token("daily", 3), token("old", 1)], (t) =>
      t.o_rev_id > 1 ? t.o_rev_id : undefined,
    );
    const events = [event(2, "open until six", "open until eight"), event(4, "", "daily")];
    expect(agreement(wikiwho, events, "add")).toEqual({
      agreed: 1,
      total: 2,
      misses: [{ revision: 3, count: 1, words: ["daily"] }],
    });
  });
});
