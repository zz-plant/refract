import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { countCitations } from "../citation-tracker.js";
import {
  buildSectionCharMap,
  countKeywordMentions,
  deriveSectionHeading,
  extractAnchorSnippet,
  extractHeadingMap,
  findSectionForText,
  removeTemplates,
  sanitizeWikitext,
  sectionLocator,
  stripLead,
  stripSection,
  stripWikitext,
  stripWikitextSections,
  stripWikitextWithSections,
} from "../wikitext-parser.js";

/** Trimmed Wikipedia revisions (CC BY-SA 4.0), named by edition or page, title and revision ID. */
const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf-8");

describe("an infobox whose last value holds a literal <", () => {
  // English Wikipedia's Pluto, revision 1387362520, trimmed to its opening
  // templates, sixteen of its infobox's parameters, the lead, and the start
  // of History and Name. The infobox ends "| flattening = <1%<ref … />" and
  // "}}". /<[^>]+>/ read "<1%" as a tag and deleted everything to the next
  // ">", a <gallery> in the Name section: the infobox's closing braces and
  // the lead went with it, and the unclosed infobox came through as prose.
  const pluto = fixture("pluto-1387362520-lead.wiki");

  it("keeps the lead, starting with the sentence Wikipedia's own extract starts with", () => {
    const [first] = stripWikitext(pluto).split("\n\n");
    expect(first).toMatch(/^Pluto \(minor-planet number 134340\) is a dwarf planet in the Kuiper belt, /);
    expect(stripWikitext(pluto)).not.toContain("{{Infobox planet");
  });

  it("keeps all four lead paragraphs in the lead and the sections after it", () => {
    const sections = stripWikitextSections(pluto);
    expect(sections.map((s) => s.section)).toEqual(["(lead)", "History", "Discovery", "Name"]);
    expect(sections[0].text.split("\n\n").map((p) => p.slice(0, 20))).toEqual([
      "Pluto (minor-planet ",
      "Pluto has a moderate",
      "Pluto has five known",
      "Pluto was discovered",
    ]);
    expect(stripLead(pluto)).toBe(sections[0].text);
    expect(findSectionForText(pluto, "In the 1840s, Urbain Le Verrier used Newtonian mechanics")).toBe("Discovery");
  });

  it("reads a < that opens no tag as text", () => {
    expect(stripWikitext("{{Infobox|a = <1%}}Lead. a < b and c > d.<br />End.")).toBe("Lead. a < b and c > d.End.");
    expect(stripWikitext('x<span class="y">z</span><sup>2</sup>')).toBe("xz2");
  });

  it("removes a tag that removing another tag puts together", () => {
    expect(stripWikitext("a<scr<b>ipt>b")).toBe("ab");
    expect(stripWikitext("a<<b>br>b")).toBe("ab");
    expect(stripWikitext("a<1<b>x>b")).toBe("a<1x>b");
  });

  it("stays linear on tags that nest as they are removed", () => {
    const start = performance.now();
    expect(stripWikitext(`${"<a".repeat(50000)}${">".repeat(50000)}end`)).toBe("end");
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("embedded files", () => {
  it("removes a file with a caption holding links, whole", () => {
    const lead =
      "[[Datei:Anarchy-symbol.svg|mini|Das ''A'' im Kreis: Ein oft benutztes [[Anarchistische Symbolik|anarchistisches Symbol]]]]\n'''Anarchismus''' ist eine politische Ideenlehre.";
    expect(stripWikitext(lead)).toBe("Anarchismus ist eine politische Ideenlehre.");
  });

  it("removes files under each listed namespace name, in any case, and keeps a visible link to one", () => {
    const text = [
      "[[File:A.jpg|thumb|One]]",
      "[[image:B.jpg|Two [[x|y]]]]",
      "[[Fichier:C.jpg|vignette|Trois]]",
      "[[Archivo:D.svg|thumb|[[Símbolos anarquistas#A circulada|A circulada]], uno.]]",
      "Prose, and a link to [[:File:E.jpg]].",
    ].join("\n");
    expect(stripWikitext(text)).toBe("Prose, and a link to :File:E.jpg.");
  });

  it("leaves a file link that never closes as text", () => {
    expect(stripWikitext("[[File:A.jpg|thumb|caption. Prose.")).toBe("[[File:A.jpg|thumb|caption. Prose.");
  });

  it("stays linear on many nested file links", () => {
    const start = performance.now();
    const deep = `${"[[File:a.jpg|".repeat(20000)}x${"]]".repeat(20000)} after`;
    expect(stripWikitext(deep)).toBe("after");
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("links and references in prose", () => {
  // The patterns stripMarkup read links with before it paired them by hand, one after another.
  const byPattern = (text: string) =>
    text
      .replace(/\[\[[a-z][a-z0-9_-]*:[^\]]*\]\]/g, "")
      .replace(/\[\[([^\]|]+?)\]\]/g, "$1")
      .replace(/\[\[[^\]]+?\|([^\]]+?)\]\]/g, "$1");

  it("reads every short run of brackets and bars as the patterns did", () => {
    const pieces = ["[[", "]]", "[", "]", "|", "a", "b:"];
    for (let n = 0; n < pieces.length ** 6; n++) {
      let text = "x";
      for (let k = n; k > 0; k = Math.floor(k / pieces.length)) text += pieces[k % pieces.length];
      text += "x";
      const read = stripWikitext(text);
      if (read !== byPattern(text)) expect([text, read]).toEqual([text, byPattern(text)]);
    }
  });

  it("removes references, empty or with text, and leaves one that never closes", () => {
    expect(stripWikitext('A<ref name="a" />b<ref>c</ref>d<REF name=e>f</Ref >g.')).toBe("Abdg.");
    expect(stripWikitext("A<ref>b.")).toBe("Ab.");
    expect(stripWikitext("A <references/> b.")).toBe("A  b.");
  });

  it("reads links and references that never close in linear time", () => {
    // The first took 15 seconds at 2,000 repeats and eight times that at each doubling.
    const inputs = [
      `${"[[|".repeat(2000)}${"||".repeat(2000)}`,
      "[[a|b".repeat(4000),
      ...["<ref", "<ref>", "<ref<0", "[[a:", "[[Category:"].map((opener) => opener.repeat(60_000)),
    ];
    const start = performance.now();
    for (const input of inputs) stripWikitext(input);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});

describe("French Wikipedia's apostrophe template", () => {
  it("reads {{'}} as an apostrophe", () => {
    expect(stripWikitext("L{{'}}'''anarchisme''' est une idéologie.")).toBe("L'anarchisme est une idéologie.");
  });
});

describe("stripSection", () => {
  const page = [
    "Lead.",
    "== ''Planetary'' status ==",
    "Status prose.",
    "=== Debate ===",
    "Debate prose.",
    "== Orbit ==",
    "Orbit prose.",
  ].join("\n");

  it("returns the section with its subsections, found by its heading as a reader sees it", () => {
    expect(stripSection(page, "planetary_status")).toBe("Status prose.\n\nDebate prose.");
    expect(stripSection(page, "Debate")).toBe("Debate prose.");
    expect(stripSection(page, "(lead)")).toBe("Lead.");
  });

  it("returns null for a heading the page does not have", () => {
    expect(stripSection(page, "Moons")).toBeNull();
  });

  it("gives each section its level, the lead 1", () => {
    expect(stripWikitextSections(page).map((s) => [s.section, s.level])).toEqual([
      ["(lead)", 1],
      ["''Planetary'' status", 2],
      ["Debate", 3],
      ["Orbit", 2],
    ]);
  });
});

describe("nested templates", () => {
  // Real infoboxes hold other templates. A single pass that removed only
  // templates with none inside left the infobox's own braces and parameters in
  // the prose, so "| result = …" lines were read as sentences.
  const infobox = [
    "{{Infobox military conflict",
    "| conflict = Example war",
    "| date = {{start date|2026|2|28}} – {{end date|2026|6|17}}",
    "| result = Example victory{{efn|disputed}}",
    "}}",
    "The war began in February.",
  ].join("\n");

  it("removes an infobox that contains other templates", () => {
    expect(stripWikitext(infobox)).toBe("The war began in February.");
  });

  it("removes nested templates from sanitized text", () => {
    expect(sanitizeWikitext(infobox)).toBe("The war began in February.");
    expect(sanitizeWikitext("A{{outer|{{inner}}}}B")).toBe("A B");
  });

  it("keeps an opener that never closes, with balanced templates inside it removed", () => {
    expect(removeTemplates("before {{unclosed {{cn}} after", "")).toBe("before {{unclosed  after");
  });

  it("keeps a closer with no opener", () => {
    expect(removeTemplates("text }} more {{cn}} end", "")).toBe("text }} more  end");
  });

  it("returns text without templates unchanged", () => {
    expect(removeTemplates("plain prose", "")).toBe("plain prose");
  });

  it("stays linear on deep nesting", () => {
    const depth = 50_000;
    const text = `start ${"{{a|".repeat(depth)}${"}}".repeat(depth)} end`;
    const t0 = performance.now();
    expect(removeTemplates(text, "")).toBe("start  end");
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});

describe("stripWikitext", () => {
  it("drops category tags so they cannot join the next sentence", () => {
    expect(stripWikitext("[[Category:IAU planet debate]]\n\nPluto is small.")).toBe("Pluto is small.");
    expect(stripWikitext("Pluto is small.\n[[category:Dwarf planets|Pluto]]")).toBe("Pluto is small.");
  });

  it("keeps a visible link to a category", () => {
    expect(stripWikitext("See [[:Category:Dwarf planets]].")).toBe("See :Category:Dwarf planets.");
  });

  it("drops category tags written with a wiki's local namespace name", () => {
    expect(stripWikitext("[[Kategorie:Zwergplanet]]\n\nPluto ist klein.")).toBe("Pluto ist klein.");
    expect(stripWikitext("Pluton est petite.\n[[Catégorie:Planète naine|Pluton]]")).toBe("Pluton est petite.");
    expect(stripWikitext("Pluton est petite.\n[[CATÉGORIE : Planète naine]]")).toBe("Pluton est petite.");
    expect(stripWikitext("冥王星は小さい。\n[[カテゴリ:準惑星]]\n[[Category:冥王星]]")).toBe("冥王星は小さい。");
  });

  it("keeps a visible link to a category under a local namespace name", () => {
    expect(stripWikitext("Siehe [[:Kategorie:Zwergplanet]].")).toBe("Siehe :Kategorie:Zwergplanet.");
    expect(stripWikitext("Voir [[:Catégorie:Planète naine]].")).toBe("Voir :Catégorie:Planète naine.");
    expect(stripWikitext("[[:カテゴリ:準惑星]]を参照。")).toBe(":カテゴリ:準惑星を参照。");
  });

  it("drops interlanguage links so their labels cannot join sentence text", () => {
    expect(stripWikitext("Pluto is small.\n\n[[de:Pluto (Zwergplanet)]]\n[[fr:Pluton]]")).toBe("Pluto is small.");
    expect(stripWikitext("[[zh-yue:冥王星]]Pluto is small.")).toBe("Pluto is small.");
    expect(stripWikitext("[[de:Pluto|Zwergplanet]] is small.")).toBe("is small.");
  });

  it("keeps a visible interlanguage link and a namespace link", () => {
    expect(stripWikitext("The German article: [[:de:Pluto (Zwergplanet)]].")).toBe(
      "The German article: :de:Pluto (Zwergplanet).",
    );
    expect(stripWikitext("See [[Wikipedia:Notability]] for the policy.")).toBe(
      "See Wikipedia:Notability for the policy.",
    );
  });
});

describe("stripWikitext on headings", () => {
  it("removes heading lines so they cannot open the next sentence", () => {
    expect(stripWikitext("==Planetary status==\n===Planet X?===\nPluto was found in 1930.")).toBe(
      "Pluto was found in 1930.",
    );
    expect(stripWikitext("== Fees ==\n== Board License Fees: ==\nThe fee is due on filing.")).toBe(
      "The fee is due on filing.",
    );
  });

  it("leaves a paragraph break where a heading stood", () => {
    expect(stripWikitext("Its moons include:\n* Charon\n== Orbit ==\nPluto orbits the Sun.")).toBe(
      "Its moons include:\n* Charon\n\nPluto orbits the Sun.",
    );
    expect(stripWikitext("Lead.\n\n\n== A ==\n\n== B ==\n\nBody.")).toBe("Lead.\n\nBody.");
  });

  it("keeps equals signs that are not a heading line", () => {
    expect(stripWikitext("Then a == b holds.\nx = 1")).toBe("Then a == b holds.\nx = 1");
  });

  it("drops a commented-out section with its heading", () => {
    const page = "Lead.\n<!--\n== Draft ==\nUnfinished text.\n-->\n== Orbit ==\nPluto orbits the Sun.";
    expect(stripWikitext(page)).toBe("Lead.\n\nPluto orbits the Sun.");
    expect(buildSectionCharMap(page).map((m) => m.section)).toEqual(["(lead)", "Orbit"]);
    expect(findSectionForText(page, "Pluto orbits the Sun.")).toBe("Orbit");
  });
});

describe("section offsets", () => {
  // Markup above a heading is removed from the text a sentence is searched in.
  // Offsets taken in the wikitext ran ahead of that text by the markup's
  // length, and by the headings' own, so a sentence was put under a heading
  // that came before its own.
  const page = [
    "{{Infobox planet | name = Pluto | discovered = 1930 | discoverer = Clyde Tombaugh | moons = 5}}",
    "'''Pluto''' is a [[dwarf planet]] in the [[Kuiper belt]].<ref>{{cite web |url=https://example.org/pluto |title=Pluto}}</ref>",
    "",
    "== Discovery ==",
    'Pluto was found at [[Lowell Observatory]] in 1930.<ref name="lowell">{{cite book |title=Out of the Darkness |year=1980}}</ref>',
    "",
    "== Charon ==",
    "Charon is the largest of the five known moons.",
    "",
    "== Orbit ==",
    "The orbit is eccentric and inclined.",
  ].join("\n");

  it("starts each section where its prose starts in the stripped text", () => {
    const text = stripWikitext(page).toLowerCase().replace(/\s+/g, " ");
    expect(buildSectionCharMap(page).map((m) => [m.section, text.slice(m.charOffset, m.charOffset + 12)])).toEqual([
      ["(lead)", "pluto is a d"],
      ["Discovery", "pluto was fo"],
      ["Charon", "charon is th"],
      ["Orbit", "the orbit is"],
    ]);
  });

  it("names the section each sentence sits in", () => {
    expect(findSectionForText(page, "Pluto is a dwarf planet in the Kuiper belt.")).toBe("(lead)");
    expect(findSectionForText(page, "Pluto was found at Lowell Observatory in 1930.")).toBe("Discovery");
    expect(findSectionForText(page, "Charon is the largest of the five known moons.")).toBe("Charon");
    expect(findSectionForText(page, "The orbit is eccentric and inclined.")).toBe("Orbit");
  });

  it("gives an empty section the offset of the next one", () => {
    const nested = "Lead text.\n\n== Parent ==\n=== Child ===\nText in the child.";
    expect(buildSectionCharMap(nested)).toEqual([
      { charOffset: 0, section: "(lead)" },
      { charOffset: 11, section: "Parent" },
      { charOffset: 11, section: "Child" },
    ]);
  });
});

const SAMPLE = `'''Bold text''' and ''italic''.
== History ==
The {{citation needed}} theory was first proposed in 2005.<ref name="smith2005">Smith (2005)</ref>

<!-- This is a comment -->

[[Internal link]] and [[Piped|Display]].

== See also ==
* [[Related topic]]

== References ==
{{reflist}}`;

const HEADING_SAMPLE = `Lead text here.
== First section ==
Content.
=== Subsection ===
Deeper.
== Second section ==
More.`;

describe("sanitizeWikitext", () => {
  it("strips HTML comments", () => {
    expect(sanitizeWikitext("before <!-- comment --> after")).not.toContain("comment");
  });

  it("strips ref tags", () => {
    const result = sanitizeWikitext("text<ref>citation</ref>more");
    expect(result).not.toContain("citation");
    expect(result).toContain("text");
    expect(result).toContain("more");
  });

  it("strips templates", () => {
    expect(sanitizeWikitext("{{citation needed}}")).toBe("");
  });

  it("strips wikilinks, keeping display text", () => {
    expect(sanitizeWikitext("[[Foo]] and [[Bar|baz]]")).toBe("Foo and baz");
  });

  it("strips bold and italic markers", () => {
    expect(sanitizeWikitext("'''bold''' and ''italic''")).toBe("bold and italic");
  });

  it("collapses all whitespace sequences to single spaces", () => {
    const result = sanitizeWikitext("a\n\n\n\nb");
    expect(result).toBe("a b");
  });
});

describe("sanitizeWikitext without regex backtracking", () => {
  // The regex version this replaced, kept here as the reference for its output.
  // List templates and <br>, read since (see "sanitizeWikitext on list
  // templates"), do not occur in these inputs.
  function regexSanitize(value: string): string {
    const withoutRefs = value
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<ref[^>/]*?>[\s\S]*?<\/ref>/gi, " ")
      .replace(/<ref[^>]*\/>/gi, " ");
    return removeTemplates(withoutRefs, " ")
      .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, "$1")
      .replace(/\[https?:\/\/[^\s\]]+\s*([^\]]*)\]/g, "$1")
      .replace(/'''/g, "")
      .replace(/''/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  const cases = [
    "plain",
    "a <!-- c --> b <!-- unclosed",
    "<!-->x-->y",
    'x<ref name="a">c</ref>y<REF>d</Ref>z<ref name="b" />w<ref name=c/>v',
    "x<ref>unclosed y<ref>z</ref>",
    "x<ref a/b>c</ref>d",
    "<references />and<references>x</references>",
    "[[a]] [[a|b]] [[a|b|c]] [[a|]] [[|b]] [[]] [[a]b]] [[[a]] [[a]",
    "[[x [[y]] z]]",
    "[https://e.org label here] [http://e.org] [https:// x] [https://e.org  spaced  ] [http:/e.org x] [ftp://x y]",
    "[https://e.org [[inner]] x] [[a|[https://e.org b]]]",
    "'''bold''' ''it'' '''''both''''' ''''",
    "{{a|{{b}}}} [[c|{{d}}e]] <ref>{{cite|url=x}}</ref>",
  ];

  it("gives the regex version's output on edge cases", () => {
    for (const input of cases) expect([input, sanitizeWikitext(input)]).toEqual([input, regexSanitize(input)]);
  });

  it("gives the regex version's output on random markup", () => {
    const pieces = [
      "[[",
      "]]",
      "[",
      "]",
      "|",
      "<!--",
      "-->",
      "<ref>",
      "</ref>",
      "<ref name=a/>",
      "<ref a/b>",
      "{{",
      "}}",
      "[https://e.org",
      "[http://",
      "'''",
      "''",
      " ",
      "\n",
      "a",
      "b",
      "<",
      ">",
      "/",
    ];
    let seed = 7;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed;
    };
    for (let n = 0; n < 5000; n++) {
      let input = "";
      const length = next() % 14;
      for (let k = 0; k < length; k++) input += pieces[next() % pieces.length];
      expect([input, sanitizeWikitext(input)]).toEqual([input, regexSanitize(input)]);
    }
  });

  it("stays linear on many unclosed openers", () => {
    const inputs = [
      ...["<!--", "<ref>", "<ref", "[[", "[https://x", "[https:// ", "[[a]"].map((opener) => opener.repeat(20_000)),
      `${"<ref".repeat(20_000)}>`,
      `${"[https:// ".repeat(20_000)}]`,
    ];
    for (const opener of inputs) {
      const input = opener;
      const t0 = performance.now();
      sanitizeWikitext(input);
      expect([opener.slice(0, 12), performance.now() - t0 < 500]).toEqual([opener.slice(0, 12), true]);
    }
  });
});

describe("extractHeadingMap", () => {
  it("extracts headings with positions", () => {
    const map = extractHeadingMap(HEADING_SAMPLE);
    expect(map.length).toBeGreaterThanOrEqual(3);
    expect(map[0].heading).toBe("First section");
  });
});

describe("deriveSectionHeading", () => {
  it("returns heading for a position in a section", () => {
    const heading = deriveSectionHeading(HEADING_SAMPLE, HEADING_SAMPLE.indexOf("Content"));
    expect(heading).toBe("First section");
  });

  it("returns null for lead area", () => {
    const heading = deriveSectionHeading(HEADING_SAMPLE, HEADING_SAMPLE.indexOf("Lead text"));
    expect(heading).toBeNull();
  });

  it("handles positions at the end of content", () => {
    const heading = deriveSectionHeading(HEADING_SAMPLE, HEADING_SAMPLE.length - 1);
    expect(heading).toBe("Second section");
  });
});

describe("countCitations", () => {
  it("counts ref tags, returning at least 1", () => {
    const wikitext = "One<ref>a</ref> two<ref name='b'>c</ref> three<ref>d</ref>";
    expect(countCitations(wikitext)).toBe(3);
  });

  it("counts combined refs", () => {
    expect(countCitations(SAMPLE)).toBeGreaterThan(0);
  });

  it("returns 0 when there are no refs", () => {
    expect(countCitations("Plain text with no citations.")).toBe(0);
  });
});

describe("countKeywordMentions", () => {
  it("counts mentions of a single phrase", () => {
    const result = countKeywordMentions("Earth is the third planet. Earth has one moon.", ["Earth"]);
    expect(result.totalMentions).toBe(2);
    expect(result.matchedPhrases).toBe(1);
  });

  it("counts multiple phrases", () => {
    const result = countKeywordMentions("Apple and orange are fruits. Apple is red.", ["Apple", "orange"]);
    expect(result.totalMentions).toBe(3);
    expect(result.matchedPhrases).toBe(2);
  });

  it("returns 0 for no matches", () => {
    const result = countKeywordMentions("No relevant content here.", ["pineapple"]);
    expect(result.totalMentions).toBe(0);
    expect(result.matchedPhrases).toBe(0);
  });
});

describe("extractAnchorSnippet", () => {
  it("extracts surrounding context for a keyword", () => {
    const text = "The Earth is the third planet from the Sun and the only known planet to support life.";
    const snippet = extractAnchorSnippet(text, ["Earth"]);
    expect(snippet).toBeTruthy();
    expect(snippet?.length).toBeGreaterThan(0);
  });

  it("returns null if keyword not found", () => {
    const snippet = extractAnchorSnippet("No relevant content here.", ["Nonexistent"]);
    expect(snippet).toBeNull();
  });

  it("respects radius parameter", () => {
    const text = `${"A".repeat(100)}TARGET${"B".repeat(100)}`;
    const snippet = extractAnchorSnippet(text, ["TARGET"], 10);
    expect(snippet).toBeTruthy();
    expect(snippet?.length).toBeLessThan(50);
  });
});

describe("findSectionForText", () => {
  const wikitext = `Lead text about the topic.

== History ==
Historical content about the subject.

== References ==
{{reflist}}`;

  it("finds section for text in lead", () => {
    const section = findSectionForText(wikitext, "Lead text about the topic.");
    expect(section).toBe("(lead)");
  });

  it("finds section for text in a named section", () => {
    const section = findSectionForText(wikitext, "Historical content about the subject.");
    expect(section).toBe("History");
  });

  it("returns lead for text that doesn't appear", () => {
    const section = findSectionForText(wikitext, "Text that does not appear anywhere.");
    expect(section).toBe("(lead)");
  });

  it("finds text under a heading that directly follows another", () => {
    const nested = "Lead text.\n\n== Parent ==\n=== Child ===\nText that sits in the child section.";
    expect(findSectionForText(nested, "Text that sits in the child section.")).toBe("Child");
  });
});

describe("heading parsing on a hostile line", () => {
  // A line of "=" or "==" followed by thousands of spaces took time cubic in
  // its length until 2026-09-24: four minutes at 8,000 characters.
  const spaces = " ".repeat(3000);
  const hostile = `Lead text.\n== History ==\nText in history.\n=${spaces}x\n==${spaces}x\n`;

  it("builds the section map in linear time", () => {
    const start = performance.now();
    expect(buildSectionCharMap(hostile).map((m) => m.section)).toEqual(["(lead)", "History"]);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("locates text in linear time", () => {
    const start = performance.now();
    expect(findSectionForText(hostile, "Text in history.")).toBe("History");
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("maps headings in linear time", () => {
    const start = performance.now();
    expect(extractHeadingMap(hostile).map((h) => h.heading)).toEqual(["History"]);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("keeps a heading to one line", () => {
    // The old pattern's \s matched newlines, so "==" and "Title ==" on
    // consecutive lines read as one heading.
    expect(extractHeadingMap("Lead.\n==\nTitle ==\n")).toEqual([]);
    expect(extractHeadingMap("== a = b ==  \n====\n")).toEqual([
      { position: 0, heading: "a = b" },
      { position: 14, heading: "" },
    ]);
  });
});

describe("sanitizeWikitext on list templates", () => {
  // An infobox value's words often sit in a list template. Removed with every
  // other template, "Ongoing<br>{{blist|…}}" read as "Ongoing<br>", so an item
  // added or removed looked like a change to markup alone.
  it("keeps each list item, after a separator", () => {
    expect(
      sanitizeWikitext(
        "[[List of ongoing armed conflicts|Ongoing]]<br>{{blist|[[Strait crisis (2026)|Strait crisis]]|Escalation of the border conflict}}",
      ),
    ).toBe("Ongoing · Strait crisis · Escalation of the border conflict");
  });

  it("reads the list template names without regard to case or underscores", () => {
    for (const name of ["blist", "Bulleted_list", "UBL", "ubil", "unbulleted list", "hlist"]) {
      expect([name, sanitizeWikitext(`{{${name}|a|b}}`)]).toEqual([name, "a · b"]);
    }
  });

  it("reads a plainlist's lines as items, without their markers", () => {
    expect(sanitizeWikitext("{{plainlist|\n* a\n* [[b|c]]\n}}")).toBe("a · c");
    expect(sanitizeWikitext("{{Flatlist|\n# one\n# two}}")).toBe("one · two");
    expect(sanitizeWikitext("{{blist\n|first\n|second\n}}")).toBe("first · second");
  });

  it("drops named arguments, as MediaWiki reads them", () => {
    expect(sanitizeWikitext("{{ubl|class=nowrap|a|style = x|b}}")).toBe("a · b");
    // An "=" inside a link or a nested template does not name the argument.
    expect(sanitizeWikitext("{{blist|[[a=b|c]]|d{{efn|e=f}}}}")).toBe("c · d");
  });

  it("removes references before reading items, so a ref's name= does not drop the item", () => {
    expect(sanitizeWikitext('{{blist|a<ref name="x">cite</ref>|b<ref name="y" />}}')).toBe("a · b");
  });

  it("expands lists nested in lists, and still removes other templates", () => {
    expect(sanitizeWikitext("{{blist|a|{{ubl|b|c}}}}")).toBe("a · b · c");
    expect(sanitizeWikitext("x{{efn|y}}{{blist|z}}")).toBe("x · z");
    expect(sanitizeWikitext("{{infobox|status={{blist|a|b}}}}")).toBe("");
  });

  it("keeps nowrap's text on its own, without a separator", () => {
    expect(sanitizeWikitext("from {{nowrap|28 February}} on")).toBe("from 28 February on");
  });

  it("reads line breaks as spaces", () => {
    expect(sanitizeWikitext("a<br>b<br/>c<BR />d")).toBe("a b c d");
  });

  it("leaves an opener that never closes as text", () => {
    expect(sanitizeWikitext("{{blist|a")).toBe("{{blist|a");
  });

  it("stays linear and bounded on deep or unclosed lists", () => {
    const inputs = [
      "{{blist|".repeat(20_000),
      `${"{{blist|".repeat(20_000)}x${"}}".repeat(20_000)}`,
      `{{blist|${"a|".repeat(50_000)}}}`,
    ];
    for (const input of inputs) {
      const t0 = performance.now();
      sanitizeWikitext(input);
      expect([input.slice(0, 12), performance.now() - t0 < 500]).toEqual([input.slice(0, 12), true]);
    }
  });
});

describe("character references", () => {
  it("reads numeric and common named references as a reader sees them, in one pass", () => {
    expect(
      stripWikitext("Greek &#945; and &#x3B1;, a half-life of 20&nbsp;seconds &mdash; and &amp;lt;b&amp;gt; as text."),
    ).toBe("Greek α and α, a half-life of 20 seconds — and &lt;b&gt; as text.");
    // Unknown names and impossible code points stay as written.
    expect(stripWikitext("&madeup; &#xD800; &#1114112;")).toBe("&madeup; &#xD800; &#1114112;");
  });
});

describe("sectionLocator", () => {
  const page = [
    "'''Pluto'''   is a [[dwarf planet]].",
    "== Discovery ==",
    "Clyde Tombaugh found Pluto in 1930.\nHe was 24.",
    "=== Naming ===",
    "Venetia Burney proposed the name.",
    "== Orbit ==",
    "Pluto orbits the Sun every 248 years.",
  ].join("\n\n");

  it("names for each text the section findSectionForText names, from one stripped page", () => {
    const locate = sectionLocator(stripWikitextWithSections(page));
    const texts = [
      "Pluto is a dwarf planet.",
      "Clyde Tombaugh found Pluto in 1930.",
      "HE WAS   24.",
      "Venetia Burney proposed the name.",
      "Pluto orbits the Sun every 248 years.",
      "A sentence the page does not hold.",
      "",
    ];
    expect(texts.map(locate)).toEqual(texts.map((t) => findSectionForText(page, t)));
    expect(texts.map(locate)).toEqual(["(lead)", "Discovery", "Discovery", "Naming", "Orbit", "(lead)", "(lead)"]);
  });

  it("puts the page into its searched form once, however many texts are located", () => {
    const stripped = stripWikitextWithSections(page);
    let reads = 0;
    const counted = {
      sections: stripped.sections,
      get text() {
        reads++;
        return stripped.text;
      },
    };
    const locate = sectionLocator(counted);
    expect(reads).toBe(0);
    for (let i = 0; i < 50; i++) locate("Pluto orbits the Sun every 248 years.");
    expect(reads).toBe(1);
  });
});

describe("stripLead on early and template-heavy leads", () => {
  it("reads a heading on a page saved with Windows line ends", () => {
    // Nationalism, revision 192633 (2003): CRLF line ends kept "=== Views of Nationalism ===" from
    // being read as a heading, so the whole page read as the lead.
    const wikitext =
      "'''Nationalism''' is the striving to create or sustain a nation.\r\n\r\n=== Views of Nationalism ===\r\n\r\nFor Benedict Anderson, nations are an illusion.\r\n";
    expect(stripLead(wikitext)).toBe("Nationalism is the striving to create or sustain a nation.");
    expect(stripWikitextSections(wikitext).map((s) => s.section)).toEqual(["(lead)", "Views of Nationalism"]);
  });

  it("reads external links as their labels, and a bare one as nothing", () => {
    // Ceres, revision 4169557 (2004).
    expect(
      stripLead(
        "'''1 Ceres''' has a diameter of 960 &times; 932 km[http://nssdc.gsfc.nasa.gov/planetary/factsheet/asteroidfact.html], per [https://example.org/report NASA's ''fact sheet''].",
      ),
    ).toBe("1 Ceres has a diameter of 960 × 932 km, per NASA's fact sheet.");
  });

  it("reads typographic and Latin-1 entities", () => {
    expect(stripLead("It is 12&deg;C, &plusmn;2&deg;, in Z&uuml;rich &mdash; &laquo;cold&raquo;.")).toBe(
      "It is 12°C, ±2°, in Zürich — «cold».",
    );
    expect(stripLead("An &unknown; name stays.")).toBe("An &unknown; name stays.");
  });

  it("drops a bracket that only held templates, with the space before it", () => {
    expect(stripLead("'''Fascism''' ({{IPAc-en|ˈ|f|æ|ʃ|ɪ|z|əm}}) is an ideology.")).toBe("Fascism is an ideology.");
    expect(
      stripLead(
        "'''Nazism''' ({{IPAc-en|ˈ|n|ɑː|t|s|ɪ|z|əm}}; {{langx|de|Nazismus}}), the common name, is an ideology.",
      ),
    ).toBe("Nazism, the common name, is an ideology.");
  });

  it("keeps the space before a bracket that follows an emptied one", () => {
    // ar Pluto read "بلوتو(الرموز: …)" with the space between the two brackets gone.
    expect(stripLead("'''بلوتو''' ({{اللغة|la|Pluto}}) ([[رمز فلكي|الرموز]]: ♇) هو كوكب قزم.")).toBe(
      "بلوتو (الرموز: ♇) هو كوكب قزم.",
    );
    expect(
      stripLead("'''Pluto''' ({{IPA|ˈpluːtoʊ}}) (minor-planet designation: 134340 Pluto) is a dwarf planet."),
    ).toBe("Pluto (minor-planet designation: 134340 Pluto) is a dwarf planet.");
    expect(stripLead("'''X''' ({{IPA|x}}) \"the letter\" is a letter.")).toBe('X "the letter" is a letter.');
    expect(stripLead("'''X''' ({{IPA|x}}). It is a letter.")).toBe("X. It is a letter.");
  });

  it("drops a bracket that held only emptied brackets and templates", () => {
    // ar Turkey read "التُّرْكِيَّةُ ( ) هي" once the inner bracket and the audio template had gone.
    expect(
      stripLead("'''تركيا''' (({{اللغة|tr|Türkiye Cumhuriyeti}}) {{صوت|Tur-Türkiye Cumhuriyeti.ogg|استمع}}) هي دولة."),
    ).toBe("تركيا هي دولة.");
    expect(stripLead("'''X''' (({{lang|tr|Xa}}) ({{IPA|x}})) is a letter.")).toBe("X is a letter.");
    expect(stripLead("'''X''' (({{lang|tr|Xa}}); Latin: Xus) is a letter.")).toBe("X (Latin: Xus) is a letter.");
    // Two emptied brackets before a comma take back the space the first left: ar Zionism.
    expect(stripLead("'''X''' ({{lang|he|Ξ}}) ({{lang|en|X}}), a letter.")).toBe("X, a letter.");
  });

  it("drops the separator a removed template leaves at a bracket's end, and keeps the rest", () => {
    expect(stripLead("'''Eswatini''' ({{IPAc-en|ˌ|ɛ|s|w|ɑː|ˈ|t|iː|n|i}}; Swazi: Umbuso weSwatini) is a country.")).toBe(
      "Eswatini (Swazi: Umbuso weSwatini) is a country.",
    );
    expect(stripLead("'''X''' (Latin: ''Xus''; {{lang|grc|Ξ}}) is a letter.")).toBe("X (Latin: Xus) is a letter.");
  });

  it("leaves brackets that held no template as they were", () => {
    expect(stripLead("The function f() returns ( ; ) and {{cite web|url=x}}.")).toBe(
      "The function f() returns ( ; ) and .",
    );
  });
});
