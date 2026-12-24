import { describe, expect, it } from "vitest";
import {
  changedSpan,
  contentWordOverlap,
  diceCoefficient,
  pairRewordings,
  recurrences,
  sentenceDiff,
  splitSentences,
  wordDiff,
} from "../text-compare.js";

describe("diceCoefficient", () => {
  it("is twice the shared words over both sizes", () => {
    expect(diceCoefficient(new Set(["a", "b", "c"]), new Set(["b", "c", "d"]))).toBeCloseTo(2 / 3, 12);
  });

  it("is 0 for two empty sets and for one empty set", () => {
    expect(diceCoefficient(new Set(), new Set())).toBe(0);
    expect(diceCoefficient(new Set(["a"]), new Set())).toBe(0);
  });

  it("is 1 for the same words, in either order", () => {
    expect(diceCoefficient(new Set(["x", "y"]), new Set(["y", "x"]))).toBe(1);
  });
});

describe("contentWordOverlap", () => {
  const a = "Zionism is an ethnocultural nationalist movement that emerged in Europe";
  const b = "Zionism is an ethnic nationalist movement that emerged in late 19th-century Europe";

  it("scores content words and lists the words only one has, in order", () => {
    const o = contentWordOverlap(a, b);
    expect(o.onlyA).toEqual(["ethnocultural"]);
    expect(o.onlyB).toEqual(["ethnic", "late", "19th", "century"]);
    expect(o.score).toBeCloseTo((2 * 5) / (6 + 9), 12);
  });

  it("is 0 when neither text has a content word", () => {
    expect(contentWordOverlap("it is", "of the").score).toBe(0);
  });
});

describe("wordDiff and changedSpan", () => {
  it("finds one changed word", () => {
    const before = "Zionism is an ethnocultural nationalist movement.";
    const after = "Zionism is an ethnic nationalist movement.";
    expect(wordDiff(before, after)).toEqual([
      { op: "same", text: "Zionism is an" },
      { op: "del", text: " ethnocultural" },
      { op: "add", text: " ethnic" },
      { op: "same", text: " nationalist movement." },
    ]);
    expect(changedSpan(before, after)).toEqual({ del: "ethnocultural", add: "ethnic" });
  });

  it("finds words added only", () => {
    expect(changedSpan("Pluto is a dwarf planet.", "Pluto is a dwarf planet in the Kuiper belt.")).toEqual({
      del: "",
      add: "in the Kuiper belt",
    });
  });

  it("is null for two separate stretches; punctuation alone doesn't part a stretch", () => {
    expect(changedSpan("A red big cat sat here.", "A blue big dog sat here.")).toBeNull();
    expect(changedSpan("It was a red, round ball.", "It was a blue, square ball.")).toEqual({
      del: "red round",
      add: "blue square",
    });
  });

  it("is null when nothing changed, and for a stretch past the limits", () => {
    expect(changedSpan("Same.", "Same.")).toBeNull();
    const before = "It is a movement.";
    const after = "It is a broad political and cultural movement.";
    expect(changedSpan(before, after)).toEqual({ del: "", add: "broad political and cultural" });
    expect(changedSpan(before, after, { maxWords: 3 })).toBeNull();
    expect(changedSpan(before, after, { maxChars: 10 })).toBeNull();
  });
});

describe("splitSentences", () => {
  it("doesn't break after an abbreviation or an initial", () => {
    expect(
      splitSentences(
        "Following its acquisition of Warner Bros. Discovery on October 6, 2026, it adopted its current name. It is based in Los Angeles.",
      ),
    ).toEqual([
      "Following its acquisition of Warner Bros. Discovery on October 6, 2026, it adopted its current name.",
      "It is based in Los Angeles.",
    ]);
    expect(splitSentences("The novel was written by J. R. R. Tolkien over many years. It sold widely.")).toEqual([
      "The novel was written by J. R. R. Tolkien over many years.",
      "It sold widely.",
    ]);
    const bill = "The bill passed the U.S. Senate in a close vote. It then went to the House.";
    expect(splitSentences(bill)).toHaveLength(2);
  });

  it("leaves out sentences shorter than minLength", () => {
    expect(splitSentences("Short. This one is long enough to keep.", { minLength: 20 })).toEqual([
      "This one is long enough to keep.",
    ]);
    expect(splitSentences("Short. This one is long enough to keep.")).toEqual([
      "Short.",
      "This one is long enough to keep.",
    ]);
  });
});

describe("sentenceDiff and pairRewordings", () => {
  const a = "Several theater chains have implemented restrictions on wearing costumes.";
  const b = "The film grossed over $1 billion worldwide.";

  it("doesn't count a copyedit, a merge or a split as a change", () => {
    expect(sentenceDiff([a, b], ["Several theater chains implemented restrictions on wearing costumes.", b])).toEqual({
      added: [],
      removed: [],
    });
    const merged = `${a.slice(0, -1)} and the film grossed over $1 billion worldwide.`;
    expect(sentenceDiff([a, b], [merged])).toEqual({ added: [], removed: [] });
    expect(sentenceDiff([merged], [a, b])).toEqual({ added: [], removed: [] });
  });

  it("finds a new sentence and one taken out", () => {
    const c = "It was released in cinemas in the United States in October.";
    expect(sentenceDiff([a, b], [b, c])).toEqual({ added: [c], removed: [a] });
  });

  it("pairs a rewording with what it rewords; the rest stays added or taken out", () => {
    const p = pairRewordings({
      removed: ["Theranos was a diagnostics start-up based in Palo Alto.", "It was founded in 2003."],
      added: ["Theranos was a blood testing start-up based in Palo Alto.", "Its founder was later convicted of fraud."],
    });
    expect(p.reworded).toEqual([
      {
        from: "Theranos was a diagnostics start-up based in Palo Alto.",
        to: "Theranos was a blood testing start-up based in Palo Alto.",
      },
    ]);
    expect(p.added).toEqual(["Its founder was later convicted of fraud."]);
    expect(p.removed).toEqual(["It was founded in 2003."]);
  });

  it("pairs by minScore", () => {
    const c = {
      removed: ["Pluto is the ninth planet from the Sun."],
      added: ["Pluto was the ninth planet from the Sun, astronomers said."],
    };
    expect(pairRewordings(c).reworded).toHaveLength(1);
    expect(pairRewordings(c, { minScore: 0.9 }).reworded).toHaveLength(0);
    // Under half the content words shared: an addition and a removal, not a rewording.
    const apart = {
      removed: ["Pluto is a planet in the Solar System."],
      added: ["Pluto is a dwarf planet in the Kuiper belt."],
    };
    expect(pairRewordings(apart).reworded).toHaveLength(0);
  });
});

describe("recurrences", () => {
  const seq = [
    { text: "Pluto is the ninth planet from the Sun.", revId: 1 },
    { text: "Pluto is a dwarf planet in the Kuiper belt.", revId: 2 },
    { text: "Pluto is the ninth planet from the Sun.", revId: 3 },
    { text: "Pluto is a dwarf planet in the Kuiper belt.", revId: 4 },
    { text: "Pluto is the ninth planet from the Sun.", revId: 5 },
  ];

  it("finds wordings that come back after another, most returns first", () => {
    expect(recurrences(seq)).toEqual([
      { text: "Pluto is the ninth planet from the Sun.", times: 2, revIds: [3, 5] },
      { text: "Pluto is a dwarf planet in the Kuiper belt.", times: 1, revIds: [4] },
    ]);
  });

  it("doesn't count a wording that only holds", () => {
    expect(recurrences([seq[0], seq[0], seq[1]])).toEqual([]);
  });
});
