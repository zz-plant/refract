import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { countCitations } from "../citation-tracker.js";
import { sentenceCitations } from "../sentence-citations.js";
import { splitSentences } from "../text-compare.js";
import { stripLead } from "../wikitext-parser.js";
import { definitionalSentence } from "../wording.js";

const SENTENCE = "Pluto is a dwarf planet.";
/** The sources on `'''Pluto''' is a dwarf planet.` with this markup after its full stop. */
const after = (markup: string, rest = "") =>
  sentenceCitations(`'''Pluto''' is a [[dwarf planet]].${markup} It was found in 1930.\n${rest}`, SENTENCE);
const labels = (markup: string, rest = "") => after(markup, rest)?.sources.map((s) => s.label);

describe("sentenceCitations", () => {
  it("reads citations inside the sentence and right after it, not the next sentence's or the one before's", () => {
    const text =
      "Space is big.<ref>https://before.example/a</ref> '''Pluto'''<ref>https://inside.example/a</ref> is a " +
      "dwarf planet.<ref>https://one.example/a</ref> <ref>https://two.example/a</ref> It was found" +
      "<ref>https://next.example/a</ref> in 1930.<ref>https://last.example/a</ref>";
    expect(sentenceCitations(text, SENTENCE)).toEqual({
      count: 3,
      sources: [
        { label: "inside.example", kind: "domain" },
        { label: "one.example", kind: "domain" },
        { label: "two.example", kind: "domain" },
      ],
    });
  });

  it("finds a named reference's definition anywhere in the text", () => {
    const body = '== Notes ==\n{{reflist|refs=<ref name="IAU 2006">{{cite web|url=https://www.iau.org/x}}</ref>}}';
    expect(labels('<ref name="IAU 2006" />', body)).toEqual(["iau.org"]);
    expect(labels("<ref name='IAU 2006'></ref>", body)).toEqual(["iau.org"]);
    // Two names that share a first word are two references.
    const two =
      '<ref name="IAU 2007">{{cite book|title=Later}}</ref>\n<ref name="IAU 2006">{{cite book|title=Earlier}}</ref>';
    expect(labels('<ref name="IAU 2006"/><ref name="IAU 2007"/>', two)).toEqual(["Earlier", "Later"]);
  });

  it("calls a reference with no definition in the text unnamed", () => {
    expect(after('<ref name="iau"/>')).toEqual({ count: 1, sources: [{ label: "unnamed", kind: "unnamed" }] });
  });

  it("reads {{r}} as the references it names", () => {
    const body =
      "<ref name=iau>{{cite web|url=https://iau.org/x}}</ref><ref name=nasa>{{cite web|url=https://nasa.gov/x}}</ref>";
    expect(after("{{r|iau|nasa|p1=4}}", body)).toMatchObject({ count: 2 });
    expect(labels("{{r|iau|nasa|p1=4}}", body)).toEqual(["iau.org", "nasa.gov"]);
    expect(after("{{r|iau|group=note}}", body)?.count).toBe(0);
  });

  it("reads shortened footnotes, in the text and in a reference", () => {
    expect(after("{{sfn|Brown|2010|p=4}}")).toEqual({
      count: 1,
      sources: [{ label: "Brown 2010", kind: "author-year" }],
    });
    expect(labels("{{sfn|Stern|Mitton|2005}}{{harv|Stern|Mitton|Jones|2005b}}")).toEqual([
      "Stern & Mitton 2005",
      "Stern et al. 2005b",
    ]);
    expect(labels("<ref>{{harvnb|Brown|2010|p=4}}; {{harvnb|Stern|2005}}</ref>")).toEqual(["Brown 2010", "Stern 2005"]);
    expect(labels("{{harvs|txt|last=Brown|year=2010}}")).toEqual(["Brown 2010"]);
    expect(labels("{{harvs|last1=Stern|last2=Mitton|year=2005}}")).toEqual(["Stern & Mitton 2005"]);
    expect(after("{{sfnm|1a1=Brown|1y=2010|2a1=Stern|2a2=Mitton|2y=2005}}")).toEqual({
      count: 1,
      sources: [
        { label: "Brown 2010", kind: "author-year" },
        { label: "Stern & Mitton 2005", kind: "author-year" },
      ],
    });
  });

  it("labels a link by its domain, and an archived copy by the original site's", () => {
    expect(labels("<ref>[https://www.nasa.gov/pluto Pluto]</ref>")).toEqual(["nasa.gov"]);
    for (const url of [
      "https://web.archive.org/web/20150714000000/https://www.nasa.gov/pluto",
      "https://web.archive.org/web/20150714000000id_/http://www.nasa.gov/pluto",
      "https://web.archive.org/web/20150714000000/www.nasa.gov/pluto",
      "https://archive.today/20150714000000/https://www.nasa.gov/pluto",
    ])
      expect(labels(`<ref>{{cite web|url=${url}|title=Pluto}}</ref>`), url).toEqual(["nasa.gov"]);
    // A copy whose link doesn't say what it is a copy of keeps the archive's name.
    expect(labels("<ref>https://archive.ph/AbCdE</ref>")).toEqual(["archive.ph"]);
    // The archive link written first doesn't stand in for the page cited.
    const both = "{{cite web|archive-url=https://web.archive.org/web/2015/https://a.example/|url=https://b.example/}}";
    expect(labels(`<ref>${both}</ref>`)).toEqual(["b.example"]);
  });

  it("labels a source without a link by its title, then its publisher, then its work", () => {
    const cite = (params: string) => after(`<ref>{{cite book|${params}}}</ref>`)?.sources[0];
    expect(cite("trans-title=No|publisher=[[Penguin Books|Penguin]]|title=''The Pluto Files''")).toEqual({
      label: "The Pluto Files",
      kind: "title",
    });
    expect(cite("last=Tyson|journal=Icarus|publisher=[[Elsevier BV|Elsevier]]")).toEqual({
      label: "Elsevier",
      kind: "publisher",
    });
    expect(cite("last=Tyson|title= |journal=Icarus")).toEqual({ label: "Icarus", kind: "work" });
    expect(cite("title={{lang|fr|Pluton}} and [[Charon (moon)|Charon]]")?.label).toBe("Pluton and Charon");
    expect(labels("<ref>{{multiref|{{cite book|title=First}}|{{cite book|title=Second}}}}</ref>")).toEqual(["First"]);
  });

  it("calls a citation written out as plain text unnamed", () => {
    expect(after("<ref>Tyson, ''The Pluto Files'', 2009, p. 4.</ref>")).toEqual({
      count: 1,
      sources: [{ label: "unnamed", kind: "unnamed" }],
    });
  });

  it("leaves out notes, references commented out, and an infobox's", () => {
    expect(after('<ref group="note">Not [https://a.example a source].</ref><ref group=n name=x />')?.count).toBe(0);
    expect(after("<!-- <ref>https://a.example</ref> -->")?.count).toBe(0);
    const infobox = "{{Infobox planet|note=Pluto is a dwarf planet.<ref>https://a.example</ref>}}\n";
    expect(sentenceCitations(`${infobox}${SENTENCE}<ref>https://b.example</ref>`, SENTENCE)?.sources).toEqual([
      { label: "b.example", kind: "domain" },
    ]);
    // A commented-out definition defines nothing.
    expect(labels("<ref name=x />", "<!-- <ref name=x>https://a.example</ref> -->")).toEqual(["unnamed"]);
  });

  it("stops at the end of the line", () => {
    expect(sentenceCitations(`${SENTENCE}\n\n<ref>https://a.example</ref> More.`, SENTENCE)?.count).toBe(0);
  });

  it("finds the sentence by its words, whatever the punctuation, and only whole ones", () => {
    const text =
      "Pluto ({{IPA|x}}<ref>https://a.example</ref>; ''Pluton'') is a dwarf-planet.<ref>https://b.example</ref>";
    expect(sentenceCitations(text, "pluto (Pluton) is a dwarf planet")?.count).toBe(2);
    expect(sentenceCitations("Pluto is a dwarf planetoid.", "Pluto is a dwarf planet")).toBeNull();
    expect(sentenceCitations(text, "Pluto is a planet")).toBeNull();
    expect(sentenceCitations(text, " ... ")).toBeNull();
  });

  it("takes the sentence definitionalSentence reads, and counts as countCitations does", () => {
    const lead =
      "'''Anarchism''' is a [[political philosophy]]{{sfn|Ward|2004|p=1}} that is sceptical of authority." +
      '<ref name="a">{{cite book|title=Anarchism}}</ref>{{r|a}} It calls for the abolition of the state.';
    const sentence = definitionalSentence(lead, "Anarchism") as string;
    expect(sentence).toBeTruthy();
    expect(sentenceCitations(lead, sentence)?.sources.map((s) => s.label)).toEqual([
      "Ward 2004",
      "Anarchism",
      "Anarchism",
    ]);
    expect(sentenceCitations(`${SENTENCE}<ref>x</ref>{{sfn|A|2001}}`, SENTENCE)?.count).toBe(
      countCitations(`${SENTENCE}<ref>x</ref>{{sfn|A|2001}}`),
    );
  });

  it.each([
    ["ar-liberalism-lead", 14],
    ["es-anarquismo-176196524-lead", 9],
    ["ja-fascism-lead", 12],
    ["tr-zionism-lead", 14],
    ["zh-anarchism-lead", 1],
  ])("finds every sentence of a real lead, and its citations: %s", (name, count) => {
    const lead = readFileSync(join(import.meta.dirname, "fixtures", `${name}.wiki`), "utf8");
    const sentences = stripLead(lead)
      .split("\n")
      .flatMap((line) => splitSentences(line))
      .filter((sentence) => /\p{L}/u.test(sentence));
    const read = sentences.map((sentence) => sentenceCitations(lead, sentence));
    expect(read).not.toContain(null);
    expect(read.reduce((sum, citations) => sum + (citations?.count ?? 0), 0)).toBe(count);
  });

  it("reads long runs of unclosed markup in linear time", () => {
    const hostile = [
      "{{".repeat(200_000),
      "[[".repeat(200_000),
      "{{r|".repeat(100_000),
      "{{sfn|a".repeat(60_000),
      '<ref name="'.repeat(40_000),
      "<ref>".repeat(80_000),
      `<ref>${"{{a|title".repeat(40_000)}</ref>`,
      `<ref>${"{{a|".repeat(50_000)}${"}}".repeat(50_000)}</ref>`,
      " |".repeat(200_000),
    ];
    for (const text of hostile) {
      const started = performance.now();
      sentenceCitations(`${SENTENCE}${text}`, SENTENCE);
      expect(performance.now() - started, text.slice(0, 20)).toBeLessThan(3000);
    }
  });
});
