import { describe, expect, it } from "vitest";
import { type PhraseRevision, phraseHistory } from "../phrase-history.js";

const HOUR = 3_600_000;
const START = Date.parse("2010-01-01T00:00:00Z");

/** One revision a day, IDs 1.., each with the lead `leadOf(index)` gives. Equal leads have equal digests. */
function page(length: number, leadOf: (index: number) => string) {
  const leads = new Map<number, string>();
  const revisions: PhraseRevision[] = Array.from({ length }, (_, i) => {
    leads.set(i + 1, leadOf(i));
    // A number in front keeps one text from reading as a revert to the last time it stood.
    return { revId: i + 1, timestamp: new Date(START + i * 24 * HOUR).toISOString(), sha1: `sha-${i}` };
  });
  const calls: Array<{ ids: number[]; section: number }> = [];
  const fetchSections = async (ids: number[], section: number) => {
    calls.push({ ids, section });
    return new Map(ids.flatMap((id) => (leads.has(id) ? [[id, leads.get(id) as string] as const] : [])));
  };
  return { revisions, fetchSections, calls };
}

const WITH = "'''Pluto''' is a [[dwarf planet]] in the [[Kuiper belt]]. It was found in 1930.";
const WITHOUT = "'''Pluto''' is the ninth planet from the Sun. It was found in 1930.";
const SENTENCE = "Pluto is a dwarf planet in the Kuiper belt.";

describe("phraseHistory", () => {
  it("finds the edit that brought a phrase in, once", async () => {
    const { revisions, fetchSections, calls } = page(3000, (i) => (i < 1234 ? WITHOUT : WITH));
    const history = await phraseHistory(revisions, "dwarf planet", fetchSections);
    expect(history).toMatchObject({
      first: { revisionId: 1235, timestamp: revisions[1234].timestamp, sentence: SENTENCE },
      last: { revisionId: 3000, sentence: SENTENCE },
      presentNow: true,
      complete: true,
    });
    expect(history.stretches).toEqual([{ first: history.first, last: history.last, removedBy: null }]);
    expect(history.requests).toBe(calls.length);
    expect(history.requests).toBeLessThanOrEqual(6);
    expect(calls.every(({ ids, section }) => ids.length <= 50 && section === 0)).toBe(true);
    // No revision is read twice.
    const read = calls.flatMap(({ ids }) => ids);
    expect(new Set(read).size).toBe(read.length);
    expect(history.revisionsRead).toBe(read.length);
  });

  it("gives each stay of a phrase that comes and goes", async () => {
    const present = (i: number) => (i >= 200 && i < 600) || (i >= 900 && i < 1500);
    const { revisions, fetchSections } = page(2000, (i) => (present(i) ? WITH : WITHOUT));
    const history = await phraseHistory(revisions, "dwarf planet", fetchSections);
    const ids = history.stretches.map((s) => [s.first.revisionId, s.last?.revisionId, s.removedBy?.revisionId]);
    expect(ids).toEqual([
      [201, 600, 601],
      [901, 1500, 1501],
    ]);
    expect(history).toMatchObject({
      first: { revisionId: 201 },
      last: { revisionId: 1500 },
      presentNow: false,
      complete: true,
    });
  });

  it("dates the first use from the first of several flickers, not the edit that made it stick", async () => {
    // In for one edit 4 before the lasting change, as in a rename argued over for an afternoon.
    const { revisions, fetchSections } = page(1000, (i) => (i === 700 || i >= 704 ? WITH : WITHOUT));
    const history = await phraseHistory(revisions, "dwarf planet", fetchSections);
    expect(history.stretches.map((s) => s.first.revisionId)).toEqual([701, 705]);
  });

  it("reads a phrase there from the first revision, and one that never appears", async () => {
    const { revisions, fetchSections } = page(300, () => WITH);
    const always = await phraseHistory(revisions, "Dwarf Planet", fetchSections);
    expect(always.first?.revisionId).toBe(1);
    expect(always.last?.revisionId).toBe(300);
    expect(always.stretches).toHaveLength(1);
    expect(await phraseHistory(revisions, "gas giant", fetchSections)).toMatchObject({
      first: null,
      last: null,
      presentNow: false,
      stretches: [],
      complete: true,
      requests: 1,
    });
  });

  it("says the answer is incomplete when requests run out, and keeps what it found", async () => {
    const present = (i: number) => (i >= 200 && i < 600) || (i >= 900 && i < 1500);
    const { revisions, fetchSections, calls } = page(2000, (i) => (present(i) ? WITH : WITHOUT));
    const whole = await phraseHistory(revisions, "dwarf planet", fetchSections);
    for (let maxRequests = 1; maxRequests < whole.requests; maxRequests++) {
      calls.length = 0;
      const part = await phraseHistory(revisions, "dwarf planet", fetchSections, { maxRequests });
      expect(part).toMatchObject({ complete: false, requests: maxRequests, last: null });
      expect(calls).toHaveLength(maxRequests);
      // Whatever it did trace is what the whole search found.
      part.stretches.forEach((stretch, i) => {
        expect(stretch.first).toEqual(whole.stretches[i].first);
        if (stretch.last) expect(stretch).toEqual(whole.stretches[i]);
      });
    }
    const exact = await phraseHistory(revisions, "dwarf planet", fetchSections, { maxRequests: whole.requests });
    expect(exact).toEqual(whole);
  });

  it("knows whether the phrase is there now even when the first request is the only one", async () => {
    const { revisions, fetchSections } = page(3000, (i) => (i < 1234 ? WITHOUT : WITH));
    const history = await phraseHistory(revisions, "dwarf planet", fetchSections, { maxRequests: 1 });
    expect(history).toMatchObject({ presentNow: true, first: null, last: { revisionId: 3000 }, complete: false });
  });

  it("skips reverted states and revisions whose text is hidden", async () => {
    const { revisions, fetchSections, calls } = page(20, (i) => (i === 5 ? WITH : WITHOUT));
    // Revision 6 put the phrase in and revision 7 restored revision 5's text the next day.
    revisions[6].sha1 = revisions[4].sha1;
    revisions[9].sha1 = undefined;
    const history = await phraseHistory(revisions, "dwarf planet", fetchSections);
    expect(history).toMatchObject({ first: null, revisionsSkipped: 2, revisionsRead: 18 });
    expect(calls.flatMap(({ ids }) => ids)).not.toContain(6);
    // The caller's own rule replaces the built-in one.
    const own = await phraseHistory(revisions, "dwarf planet", fetchSections, { revertedStates: () => new Set() });
    expect(own.first?.revisionId).toBe(6);
  });

  it("reads every revision when a source gives no digests", async () => {
    const { revisions, fetchSections } = page(10, () => WITH);
    const bare = revisions.map(({ revId, timestamp }) => ({ revId, timestamp }));
    expect(await phraseHistory(bare, "dwarf planet", fetchSections)).toMatchObject({ revisionsSkipped: 0 });
  });

  it("takes revisions in any order", async () => {
    const { revisions, fetchSections } = page(400, (i) => (i < 250 ? WITHOUT : WITH));
    const newestFirst = [...revisions].reverse();
    expect((await phraseHistory(newestFirst, "dwarf planet", fetchSections)).first?.revisionId).toBe(251);
  });

  it("ignores case, spacing, and variants of hyphens and quotation marks", async () => {
    const lead = "The party is a far\u2011right  movement known as the \u201cNew\u00a0Order\u201d.";
    const { revisions, fetchSections } = page(3, () => lead);
    for (const phrase of ["far-right", "Far right", "far\u2013right movement", '"new order"'])
      expect((await phraseHistory(revisions, phrase, fetchSections)).presentNow, phrase).toBe(true);
    expect((await phraseHistory(revisions, "farright", fetchSections)).presentNow).toBe(false);
  });

  it("matches at the start of the first line of prose only, when asked", async () => {
    const lead = "{{Infobox city}}\n:''For the oblast, see [[Kyiv Oblast]].''\n'''Kyiv''' (also Kiev) is the capital.";
    const { revisions, fetchSections } = page(5, (i) =>
      i < 2 ? lead.replace("'''Kyiv''' (also Kiev)", "'''Kiev'''") : lead,
    );
    const kyiv = await phraseHistory(revisions, "Kyiv", fetchSections, { at: "start" });
    expect(kyiv.first).toMatchObject({ revisionId: 3, sentence: "Kyiv (also Kiev) is the capital." });
    const kiev = await phraseHistory(revisions, "Kiev", fetchSections, { at: "start" });
    expect(kiev).toMatchObject({
      presentNow: false,
      last: { revisionId: 2 },
      stretches: [{ removedBy: { revisionId: 3 } }],
    });
    expect((await phraseHistory(revisions, "Kiev", fetchSections)).presentNow).toBe(true);
  });

  it("doesn't read a redirect's target as prose, or a revision without the section", async () => {
    const { revisions, fetchSections } = page(4, (i) => (i < 2 ? "#REDIRECT [[Dwarf planet]]" : WITH));
    expect((await phraseHistory(revisions, "dwarf planet", fetchSections)).first?.revisionId).toBe(3);
    const none = await phraseHistory(revisions, "dwarf planet", async () => new Map());
    expect(none).toMatchObject({ first: null, complete: true });
  });

  it("quotes both sentences when the phrase runs over a sentence break", async () => {
    const { revisions, fetchSections } = page(1, () => "It is cold. Pluto is small. It has moons.");
    const history = await phraseHistory(revisions, "small. It has", fetchSections);
    expect(history.first?.sentence).toBe("Pluto is small. It has moons.");
  });

  it("reads the section asked for", async () => {
    const { revisions, fetchSections, calls } = page(2, () => WITH);
    await phraseHistory(revisions, "dwarf planet", fetchSections, { section: 3 });
    expect(calls[0].section).toBe(3);
  });

  it("gives an empty answer for a page with no revisions, without a request", async () => {
    const { fetchSections, calls } = page(0, () => WITH);
    expect(await phraseHistory([], "x", fetchSections)).toMatchObject({ first: null, presentNow: false, requests: 0 });
    expect(calls).toEqual([]);
  });

  it("refuses a phrase or a limit it can't use, and passes on the fetcher's errors", async () => {
    const { revisions, fetchSections } = page(2, () => WITH);
    await expect(phraseHistory(revisions, " – ", fetchSections)).rejects.toThrow(RangeError);
    await expect(phraseHistory(revisions, "x", fetchSections, { maxRequests: 0 })).rejects.toThrow(RangeError);
    await expect(phraseHistory(revisions, "x", fetchSections, { section: -1 })).rejects.toThrow(RangeError);
    const failing = async () => {
      throw new Error("network down");
    };
    await expect(phraseHistory(revisions, "x", failing)).rejects.toThrow("network down");
  });
});
