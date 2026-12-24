import { afterEach, describe, expect, it } from "vitest";
import { FAKE_API, type FakeHistoryRevision, installFakeMediaWiki } from "../../tests/support/fake-mediawiki.js";
import { MAX_QUOTES, markTemplates, sentencesOf, weeklyChanges } from "../weekly-changes.js";

const NOW = Date.parse("2026-03-20T12:00:00Z");
/** `hours` before the run. The week runs from 192 hours before it to 24; old wording has to be up by 216. */
const ago = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString().replace(".000", "");

const CLOCK = "The town clock was built in 1871 by a local ironworks.";
const BRIDGE = "The bridge carries about four thousand vehicles across the river each day.";
const BRIDGE_NEW = "The bridge carries about six thousand vehicles across the river each day.";
const MARKET = "A covered market has been held beside the river every Saturday since the spring.";
const INSULT = "The mayor is a thief and everybody in the town knows it well.";

const page = (...sentences: string[]) =>
  `'''Rivergate''' is a town on the river with a long trading history.\n\n== History ==\n${sentences.join(" ")}\n`;

let restore = () => {};
afterEach(() => restore());

async function run(history: Array<Omit<FakeHistoryRevision, "revid">>) {
  restore = installFakeMediaWiki({
    history: history.map((r, i) => ({ revid: 100 + i, ...r })),
    pages: [{ pageid: 9228, ns: 0, title: "Rivergate" }],
  });
  const data = await weeklyChanges(["Rivergate"], { now: NOW, apiUrl: FAKE_API });
  return { data, page: data.pages[0], json: JSON.stringify(data) };
}

describe("weeklyChanges", () => {
  it("quotes a rewording with its old words, and a new sentence, and links Wikipedia's comparison", async () => {
    const { page: read } = await run([
      { timestamp: ago(900), content: page(CLOCK, BRIDGE) },
      { timestamp: ago(100), content: page(CLOCK, BRIDGE_NEW) },
      { timestamp: ago(60), content: page(CLOCK, BRIDGE_NEW, MARKET) },
    ]);
    expect(read).toMatchObject({ status: "read", edits: 2, undone: 0, hidden: 0, removed: 0, notQuoted: 0 });
    expect(read.reworded).toEqual([
      {
        section: "History",
        oldWordingShown: true,
        parts: [
          { op: "same", text: "The bridge carries about" },
          { op: "del", text: " four" },
          { op: "add", text: " six" },
          { op: "same", text: " thousand vehicles across the river each day." },
        ],
      },
    ]);
    expect(read.added).toEqual([{ section: "History", text: MARKET }]);
    expect(read.compareUrl).toContain("oldid=100&diff=102");
  });

  it("says nothing changed on a quiet page", async () => {
    const { page: read } = await run([{ timestamp: ago(900), content: page(CLOCK, BRIDGE) }]);
    expect(read).toMatchObject({ status: "read", edits: 0, removed: 0, reworded: [], added: [] });
  });

  it("never quotes an edit that was undone, even one up when the week began or ended", async () => {
    for (const hours of [193, 25]) {
      const { page: read, json } = await run([
        { timestamp: ago(900), content: page(CLOCK, BRIDGE) },
        { timestamp: ago(hours), content: page(CLOCK, BRIDGE, INSULT) },
        { timestamp: ago(hours - 2), content: page(CLOCK, BRIDGE) },
      ]);
      expect(json).not.toContain("thief");
      expect(read).toMatchObject({ removed: 0, added: [] });
      restore();
    }
  });

  it("counts the undone edits", async () => {
    const { page: read } = await run([
      { timestamp: ago(900), content: page(CLOCK) },
      { timestamp: ago(100), content: page(CLOCK, INSULT) },
      { timestamp: ago(99), content: page(CLOCK) },
    ]);
    expect(read).toMatchObject({ edits: 2, undone: 1 });
  });

  it("leaves out wording less than a day old, and wording taken out since the week ended", async () => {
    const { page: read, json } = await run([
      { timestamp: ago(900), content: page(CLOCK) },
      { timestamp: ago(100), content: page(CLOCK, INSULT) },
      { timestamp: ago(3), content: page(CLOCK, MARKET) },
    ]);
    expect(json).not.toContain("thief");
    expect(json).not.toContain("covered market");
    expect(read).toMatchObject({ edits: 1, added: [], notQuoted: 0 });
  });

  it("counts a sentence that was taken out without quoting it", async () => {
    const { page: read, json } = await run([
      { timestamp: ago(900), content: page(CLOCK, BRIDGE) },
      { timestamp: ago(100), content: page(CLOCK) },
    ]);
    expect(read.removed).toBe(1);
    expect(json).not.toContain("vehicles");
  });

  it("withholds old wording that was up for less than a day before the week began", async () => {
    const { page: read, json } = await run([
      { timestamp: ago(900), content: page(CLOCK) },
      { timestamp: ago(200), content: page(CLOCK, BRIDGE) },
      { timestamp: ago(100), content: page(CLOCK, BRIDGE_NEW) },
    ]);
    expect(read.reworded?.[0].oldWordingShown).toBe(false);
    expect(json).toContain("six");
    expect(json).not.toContain("four");
  });

  it("withholds old wording on a page about a living person", async () => {
    const living = "\n[[Category:Living people]]";
    const { page: read, json } = await run([
      { timestamp: ago(900), content: page(CLOCK, BRIDGE) + living },
      { timestamp: ago(100), content: page(CLOCK, BRIDGE_NEW) + living },
    ]);
    expect(read.livingPerson).toBe(true);
    expect(read.reworded?.[0].oldWordingShown).toBe(false);
    expect(json).not.toContain("four");
  });

  it("compares around a version whose text was hidden, and counts it", async () => {
    const { page: read, json } = await run([
      { timestamp: ago(900), content: page(CLOCK) },
      { timestamp: ago(30), content: page(CLOCK, INSULT), hidden: ["text"] },
      { timestamp: ago(5), content: page(CLOCK, MARKET) },
    ]);
    expect(json).not.toContain("thief");
    expect(read).toMatchObject({ status: "read", hidden: 1, added: [] });
  });

  it("quotes nothing from a page whose current text is hidden", async () => {
    const { page: read } = await run([
      { timestamp: ago(900), content: page(CLOCK) },
      { timestamp: ago(100), content: page(CLOCK, MARKET) },
      { timestamp: ago(1), content: page(INSULT), hidden: ["text"] },
    ]);
    expect(read.status).toBe("unread");
    expect(read.added).toBeUndefined();
  });

  it("stops at MAX_QUOTES and counts the rest", async () => {
    const many = Array.from(
      { length: MAX_QUOTES + 3 },
      (_, i) => `Street number ${i} was paved with stone brought from quarry ${i} nearby.`,
    );
    const { page: read } = await run([
      { timestamp: ago(900), content: page(CLOCK) },
      { timestamp: ago(100), content: page(CLOCK, ...many) },
    ]);
    expect(read.added).toHaveLength(MAX_QUOTES);
    expect(read.notQuoted).toBe(3);
  });

  it("counts sources by address and names the added ones' sites", async () => {
    const ref = (host: string) => `<ref>{{cite web |url=https://www.${host}/a |title=A}}</ref>`;
    const { page: read } = await run([
      { timestamp: ago(900), content: page(CLOCK + ref("old.example")) },
      { timestamp: ago(100), content: page(CLOCK + ref("new.example")) },
    ]);
    expect(read.sources).toEqual({ added: 1, removed: 1, addedDomains: ["new.example"] });
  });

  it("lists a page it can't find as unread and still reads the others", async () => {
    restore = installFakeMediaWiki({
      history: [{ revid: 1, timestamp: ago(900), content: page(CLOCK) }],
      pages: [{ pageid: 9228, ns: 0, title: "Rivergate" }],
    });
    const lines: string[] = [];
    const data = await weeklyChanges(["Nowhere", "Rivergate"], {
      now: NOW,
      apiUrl: FAKE_API,
      log: (l) => lines.push(l),
    });
    expect(data.pages.map((p) => p.status)).toEqual(["unread", "read"]);
    expect(lines[0]).toContain("::warning::Nowhere");
  });

  it("writes no editor's name", async () => {
    const { json } = await run([
      { timestamp: ago(900), content: page(CLOCK), user: "SomeEditor" },
      { timestamp: ago(100), content: page(CLOCK, MARKET), user: "SomeEditor", comment: "by [[User:SomeEditor]]" },
    ]);
    expect(json).not.toContain("SomeEditor");
  });
});

describe("sentencesOf", () => {
  const texts = (wikitext: string) => sentencesOf(wikitext).map((s) => s.text);

  it("marks where a template's output is missing instead of closing up over it", () => {
    expect(texts("The road is {{convert|5|km|mi}} long and ends at the harbour wall.")).toEqual([
      "The road is […] long and ends at the harbour wall.",
    ]);
  });

  it("drops footnotes, tags no reader sees, and keeps words given as an argument", () => {
    expect(
      texts(
        "The {{lang|fr|château}}{{efn|A note.}} was {{nowrap|rebuilt}} in&nbsp;1901.{{sfn|Smith|2001}}{{cn|date=May 2020}}",
      ),
    ).toEqual(["The château was rebuilt in 1901."]);
  });

  it("leaves out lists, tables, infoboxes, captions and reference sections", () => {
    expect(
      texts(
        `{{Infobox town\n| name = Rivergate\n}}\n[[File:A.jpg|thumb|A caption that reads like a sentence.]]\n{| class="wikitable"\n| A cell that reads like a sentence.\n|}\n* A list item that reads like a sentence.\nThe town has stood beside the river for centuries.\n\n== References ==\nSomebody wrote a long book about this town.`,
      ),
    ).toEqual(["The town has stood beside the river for centuries."]);
  });

  it("reads an unclosed template as no sentence at all", () => {
    expect(texts("The town {{convert|5|km has a clock tower beside the river.")).toEqual([]);
    expect(markTemplates("a {{b")).toBe("a {{b");
  });
});
