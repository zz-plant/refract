import { describe, expect, it } from "vitest";
import { closestText, daysSinceDay, droppedTerms, termLag } from "../wording-lag.js";

const WORDINGS = [
  "Pluto is the ninth planet from the Sun.",
  "Pluto is a dwarf planet in the Kuiper belt.",
  "Pluto is a dwarf planet in the Kuiper belt, a ring of bodies beyond Neptune.",
];

describe("closestText", () => {
  it("scores the text against every candidate and names the clear match", () => {
    const options = { minScore: 0.25, margin: 0.05 };
    const found = closestText("Pluto is the ninth planet of the Solar System.", WORDINGS, options);
    expect(found.scores).toHaveLength(3);
    expect(found.best?.index).toBe(0);
    expect(found.best?.score).toBe(found.scores[0]);
  });

  it("names none when the best two are within the margin", () => {
    const found = closestText("Pluto is a dwarf planet in the Kuiper belt.", WORDINGS.slice(1), {
      minScore: 0.25,
      margin: 0.5,
    });
    expect(found.best).toBeNull();
  });

  it("names none below the minimum score, and none with no candidates", () => {
    expect(closestText("A cat sat on the mat.", WORDINGS, { minScore: 0.25, margin: 0.05 }).best).toBeNull();
    expect(closestText("Pluto", [], { minScore: 0, margin: 0 })).toEqual({ scores: [], best: null });
  });

  it("rounds scores before comparing them, and takes a scorer of its own", () => {
    const score = (_text: string, candidate: string) => candidate.length / 1000;
    const found = closestText("x", ["abcd", "abc"], { minScore: 0, margin: 0.001, digits: 2, score });
    // 0.004 and 0.003 both round to 0, a tie, so no candidate is clear.
    expect(found).toEqual({ scores: [0, 0], best: null });
    expect(closestText("x", ["abcd", "abc"], { minScore: 0, margin: 0.001, score }).best).toEqual({
      index: 0,
      score: 0.004,
    });
  });

  it("counts a rounded gap of exactly the margin as clear", () => {
    const score = (_text: string, candidate: string) => (candidate === "a" ? 0.95 : 0.9);
    // 0.95 - 0.9 is 0.04999… in floating point; in hundredths it is 5.
    expect(closestText("x", ["a", "b"], { minScore: 0.5, margin: 0.05, digits: 2, score }).best).toEqual({
      index: 0,
      score: 0.95,
    });
  });
});

/** Words of five letters or more, keyed by their first six letters. */
const termsOf = (text: string) => {
  const out = new Map<string, string>();
  for (const w of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    if (w.length >= 5 && !out.has(w.slice(0, 6))) out.set(w.slice(0, 6), w);
  }
  return out;
};

const ROWS = [
  { text: "Fascism is an authoritarian nationalist ideology.", from: "2010-01-05T10:00:00Z", revId: 1 },
  { text: "Fascism is a far-right authoritarian political movement.", from: "2014-03-02T08:00:00Z", revId: 2 },
  { text: "Fascism is a far-right nationalist movement.", from: "2016-06-10T12:00:00Z", revId: 3 },
  { text: "Fascism is a far-right authoritarian ultranationalist movement.", from: "2020-09-01T00:00:00Z", revId: 4 },
];

describe("droppedTerms", () => {
  it("orders terms dropped by one change the same whatever the host's locale", () => {
    const rows = [
      { text: "zebra älgen", from: "2020-01-01T00:00:00Z", revId: 1 },
      { text: "none", from: "2020-02-01T00:00:00Z", revId: 2 },
    ];
    const words = (text: string) => new Map(text.split(" ").map((w) => [w, w] as [string, string]));
    expect(droppedTerms(rows, words).map((d) => d.term)).toEqual(["älgen", "zebra"]);
  });

  it("lists terms taken out and never put back, dated by the last change that took them out", () => {
    const dropped = droppedTerms(ROWS, termsOf);
    expect(dropped.map((d) => [d.term, d.droppedAt, d.revId, d.index])).toEqual([
      ["ideology", "2014-03-02T08:00:00Z", 2, 1],
      ["political", "2016-06-10T12:00:00Z", 3, 2],
      ["nationalist", "2020-09-01T00:00:00Z", 4, 3],
    ]);
  });

  it("drops nothing from a single wording", () => {
    expect(droppedTerms(ROWS.slice(0, 1), termsOf)).toEqual([]);
  });
});

describe("termLag", () => {
  const dropped = droppedTerms(ROWS, termsOf);

  it("gives the dropped terms a later text still uses, with the days since each drop", () => {
    const terms = termsOf("Fascism is an authoritarian political ideology.");
    // 2014-03-02 to 2024-01-01 is 3,592 days; 2016-06-10 to 2024-01-01 is 2,761.
    expect(termLag(terms, "2024-01-01T00:00:00Z", dropped)).toEqual([
      { term: "ideology", droppedAt: "2014-03-02T08:00:00Z", days: 3592 },
      { term: "political", droppedAt: "2016-06-10T12:00:00Z", days: 2761 },
    ]);
  });

  it("leaves out a text from the day of the drop, which could predate it", () => {
    const terms = termsOf("Fascism is a nationalist movement.");
    expect(termLag(terms, "2020-09-01T23:00:00Z", dropped)).toEqual([]);
    expect(termLag(terms, "2020-09-02T01:00:00Z", dropped)).toEqual([
      { term: "nationalist", droppedAt: "2020-09-01T00:00:00Z", days: 1 },
    ]);
    expect(termLag(terms, "2020-09-01T23:00:00Z", dropped, { minDays: 0 })).toHaveLength(1);
  });
});

describe("daysSinceDay", () => {
  it("counts from the start of the first day, rounding down", () => {
    expect(daysSinceDay("2020-01-01T22:00:00Z", "2020-01-02T01:00:00Z")).toBe(1);
    expect(daysSinceDay("2020-01-01", "2020-01-01T23:59:59Z")).toBe(0);
  });

  it("takes the UTC day of a timestamp with an offset", () => {
    // 23:30 at -02:00 is 01:30 on January 2 UTC.
    expect(daysSinceDay("2020-01-01T23:30:00-02:00", "2020-01-02T12:00:00Z")).toBe(0);
  });
});
