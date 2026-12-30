import { describe, expect, it } from "vitest";
import {
  closingBox,
  closingExcerpt,
  openingQuestion,
  signatureDate,
  talkSection,
  withoutSignature,
} from "../talk-closes.js";

// Made-up talk text in the two shapes closes take on Wikipedia, with made-up editors.
const ARCHIVE_TOP = `{{archive top|Clear consensus here. One editor's argument, a {{xt|"blood libel"}}, cited no policy. '''There is a consensus that the sentence referenced in the OP is compliant with NPOV and should remain in the lead and the body.''' Several participants, including [[User:Fernwick|Fernwick]], raised weight. [[User:Quillmoss|Quillmoss]] ([[User talk:Quillmoss|talk]]) 20:19, 4 January 2025 (UTC) }} <!-- [[User:DoNotArchiveUntil]] 19:01, 4 January 2025 (UTC) -->{{User:ClueBot III/DoNotArchiveUntil|1736017267}}
{{rfc|pol|rfcid=ABC}}
Should the sentence "X was described as Y" be removed from the lead and the body? [[User:Brindle Oak|Brindle Oak]] ([[User talk:Brindle Oak|talk]]) 10:00, 1 November 2024 (UTC)
:Keep. [[User:Fernwick|Fernwick]] ([[User talk:Fernwick|talk]]) 11:00, 1 November 2024 (UTC)
{{archive bottom}}`;

const CLOSED_RFC_TOP = `{{closed rfc top | result =There is '''consensus against Option A'''. On the balance of arguments, support for D is somewhat stronger. {{ping|Brindle Oak}} asked for a reclose. [[User:Quillmoss|Quillmoss]] 09:15, 2 June 2026 (UTC)}}
Which wording should the section on history use? Options A, B, C, D. [[User:Fernwick|Fernwick]] 08:00, 1 April 2026 (UTC)
{{closed rfc bottom}}`;

describe("talkSection", () => {
  const page = "== Intro ==\nhi\n== RfC on the '''lead''' ==\nbody\n=== Survey ===\nvotes\n== Next ==\nother";
  it("reads down to the next heading at its level, matching headings folded", () => {
    expect(talkSection(page, "RfC on the lead")).toBe("body\n=== Survey ===\nvotes");
    expect(talkSection(page, "rfc_on_the_LEAD")).toBe("body\n=== Survey ===\nvotes");
    expect(talkSection(page, "Survey")).toBe("votes");
    expect(talkSection(page, "Missing")).toBeNull();
  });
  it("reads headings and comments in one pass, as the patterns they replace did", () => {
    expect(talkSection("==   ''Lead''   ==\nUnder it.\n== Next ==", "lead")).toBe("Under it.");
    expect(talkSection("== <span>Le</span>ad ==\nTagged.", "lead")).toBe("Tagged.");
    expect(talkSection(`== ${" ".repeat(50_000)}x\nnot a heading`, "x")).toBeNull();
    expect(closingExcerpt("Consensus to keep. <!-- hidden --> Done here. <!-- unclosed")?.text).toBe(
      "Consensus to keep.",
    );
  });
});

describe("closingBox", () => {
  it("reads the first unnamed parameter and the result parameter", () => {
    expect(closingBox(ARCHIVE_TOP)?.statement).toMatch(/^Clear consensus here\./);
    expect(closingBox(CLOSED_RFC_TOP)?.statement).toMatch(/^There is '''consensus against Option A'''/);
    expect(closingBox("{{rfc|pol}}\nJust a question. [[User:A|A]] 10:00, 1 May 2020 (UTC)")).toBeNull();
  });

  it("dates a close by the closer's signature", () => {
    expect(signatureDate(closingBox(ARCHIVE_TOP)?.statement ?? "")).toBe("2025-01-04");
    expect(signatureDate(closingBox(CLOSED_RFC_TOP)?.statement ?? "")).toBe("2026-06-02");
    expect(signatureDate("no signature")).toBeNull();
    expect(signatureDate("10:00, 1 Smarch 2020 (UTC)")).toBeNull();
  });

  it("a box further down, around a side thread, isn't the close", () => {
    const side = `Is the lead fine? [[User:A1|A1]] 10:00, 1 May 2020 (UTC)\n{{atop|Off topic. [[User:B2|B2]] 11:00, 1 May 2020 (UTC)}}\nchat\n{{abot}}`;
    expect(closingBox(side)).toBeNull();
  });

  it("skips a closing box hidden in a comment", () => {
    const section =
      "<!-- {{atop|Old draft decision}} -->\n{{atop|Consensus to keep. [[User:Quillmoss|Q]] 10:00, 3 March 2021 (UTC)}}\nWhat should the lead say?";
    const box = closingBox(section);
    expect(box?.statement).toMatch(/^Consensus to keep\./);
    expect(openingQuestion(section, box).trim()).toBe("What should the lead say?");
  });

  it("a box whose braces never close is none", () => {
    expect(closingBox("{{atop|unfinished")).toBeNull();
    expect(closingBox("{{open {{atop|Keep.}}")).toBeNull();
  });

  it("tells a named parameter from the statement, whatever spaces are around the name", () => {
    expect(closingBox("{{atop|status = done|Keep it.}}")?.statement).toBe("Keep it.");
    expect(closingBox("{{atop|\n\t my note 2 \n= x|Keep it.}}")?.statement).toBe("Keep it.");
    expect(closingBox("{{atop| = x|Keep it.}}")?.statement).toBe("Keep it.");
    // No name before the "=", or one with other characters in it: a statement that holds an "=".
    expect(closingBox("{{atop|=x|Keep it.}}")?.statement).toBe("=x");
    expect(closingBox("{{atop|a\nb=x|Keep it.}}")?.statement).toBe("a\nb=x");
    expect(closingBox("{{atop|Keep: 2+2=4|other}}")?.statement).toBe("Keep: 2+2=4");
  });

  it("reads the box's name with nested templates and spaces around it", () => {
    expect(closingBox("{{a|{{b}}}}{{ Archive_top\n|{{tq|Yes}} to all}}")?.statement).toBe("{{tq|Yes}} to all");
    expect(closingBox("{{atop}}\nchat")).toEqual({ statement: "", end: 8 });
    expect(closingBox("{{atop2|Keep.}}")).toBeNull();
  });
});

describe("text written to be slow", () => {
  // Each took five seconds or more with a pattern that could read the same characters in many ways, and takes a
  // millisecond or so now. The limit sits far from both, so a slow machine doesn't fail it.
  const quick = (run: () => void) => {
    const start = performance.now();
    run();
    expect(performance.now() - start).toBeLessThan(1500);
  };

  it("closingBox reads a parameter with a long run of spaces", () => {
    const section = `{{atop|${" ".repeat(4000)}!}}\nShould it change? [[User:A1|A1]] 10:00, 1 May 2020 (UTC)`;
    quick(() => expect(closingBox(section)?.statement).toBe("!"));
  });

  it("closingBox reads templates nested thousands deep", () => {
    const depth = 20_000;
    quick(() => expect(closingBox(`${"{{".repeat(depth)}${"}}".repeat(depth)}`)).toBeNull());
  });

  it("closingExcerpt reads links and references that never close", () => {
    const tail = " and the rest. Consensus to keep it.";
    quick(() => {
      closingExcerpt(`${"[http://a:".repeat(3000)}${"\t".repeat(3000)}${tail}`);
      for (const opener of ["[[|", "<ref", "<a", "[[User:"]) closingExcerpt(opener.repeat(60_000) + tail);
    });
  });
});

describe("text written to be slow: quotes and names", () => {
  // The limit is far above what these take now (a few hundredths of a second) and far below what they took (5 to 30).
  const quick = (run: () => void) => {
    const start = performance.now();
    run();
    expect(performance.now() - start).toBeLessThan(1500);
  };

  it.each(["{{tq|", "{{tq|1=", "{{ xt | 1 = "])(
    "closingExcerpt reads %s and a long run of spaces that never closes",
    (opener) => {
      quick(() => {
        const excerpt = closingExcerpt(`Consensus is to keep the lead. ${opener}${" ".repeat(60_000)}x`);
        expect(excerpt?.text).toMatch(/^Consensus is to keep the lead\. .* x$/);
      });
    },
  );

  it("closingExcerpt checks thousands of sentences against thousands of names", () => {
    const pings = Array.from({ length: 4000 }, (_, i) => `{{u|n${i}x}}`).join(" ");
    quick(() => {
      const excerpt = closingExcerpt(
        `${pings} ${"Ab. ".repeat(4000)}Consensus is to keep it. N12x agreed on consensus.`,
      );
      expect(excerpt?.text).toBe("Consensus is to keep it.");
    });
  });
});

describe("closingExcerpt: quotes and names", () => {
  it("keeps a quote's words however it is spaced", () => {
    for (const quote of ["{{tq|the lead}}", "{{tq|  the lead}}", "{{tq| 1 =  the lead}}", "{{tq|the lead|q=y}}"])
      expect(closingExcerpt(`Consensus is that ${quote} stays.`)?.text).toBe("Consensus is that the lead stays.");
  });

  it("drops a sentence with a name as whole words, also where one name ends another", () => {
    const avoid = new Set(["bob smith", "smith"]);
    const text = (sentence: string) => closingExcerpt(`${sentence} The rest stays as it was.`, { avoid })?.text;
    expect(text("As Bob Smith said, keep it.")).toBe("The rest stays as it was.");
    expect(text("As Bob Smithson said, keep it.")).toBe("As Bob Smithson said, keep it.");
    expect(text("As Blacksmith said, keep it.")).toBe("As Blacksmith said, keep it.");
    expect(text("As a smith said, keep it.")).toBe("The rest stays as it was.");
  });
});

describe("openingQuestion", () => {
  it("is what follows the box, up to the first signature", () => {
    const q = openingQuestion(ARCHIVE_TOP, closingBox(ARCHIVE_TOP));
    expect(q).toContain("removed from the lead and the body");
    expect(q).not.toContain("Keep.");
    expect(q).not.toContain("DoNotArchiveUntil]]");
  });

  it("with no box and no signature, the first 2,000 characters", () => {
    expect(openingQuestion("x".repeat(3000), null)).toHaveLength(2000);
  });
});

describe("closingExcerpt", () => {
  const avoid = new Set(["fernwick", "quillmoss", "brindle oak"]);

  it("quotes the bold decision, with no signature", () => {
    const e = closingExcerpt(closingBox(ARCHIVE_TOP)?.statement ?? "", { avoid });
    expect(e?.text).toBe(
      "There is a consensus that the sentence referenced in the OP is compliant with NPOV and should remain in the lead and the body.",
    );
    expect(e?.cut).toBe(true);
  });

  it("never quotes a sentence that names an editor", () => {
    const e = closingExcerpt(closingBox(CLOSED_RFC_TOP)?.statement ?? "", { avoid });
    expect(e?.text).toBe("There is consensus against Option A.");
    for (const n of ["Quillmoss", "Fernwick", "Brindle", "User:", "UTC"]) expect(e?.text ?? "").not.toContain(n);
  });

  it("collects the names to avoid from the context, by default the statement", () => {
    const statement = "There is consensus per Fernwick. Discussion ran a month.";
    expect(closingExcerpt(statement)?.text).toBe("There is consensus per Fernwick.");
    expect(closingExcerpt(statement, { context: "[[User:Fernwick|F]] 10:00, 3 March 2021 (UTC)" })?.text).toBe(
      "Discussion ran a month.",
    );
    const pinged = "{{ping|Harrowgate}} There is consensus per Harrowgate. Discussion ran a month.";
    expect(closingExcerpt(pinged)?.text).toBe("Discussion ran a month.");
    const at = "@Harrowgate: There is consensus per Harrowgate. Discussion ran a month.";
    expect(closingExcerpt(at)?.text).toBe("Discussion ran a month.");
  });

  it("without bold, the last sentence naming a consensus, else the first", () => {
    const s =
      "Discussion ran a month. There is no consensus to change the wording. Editors may revisit later. [[User:Quillmoss|Q]] 10:00, 3 March 2021 (UTC)";
    expect(closingExcerpt(s, { avoid })?.text).toBe("There is no consensus to change the wording.");
    expect(closingExcerpt("Withdrawn by the proposer. Nothing else to add.", { avoid })?.text).toBe(
      "Withdrawn by the proposer.",
    );
  });

  it("keeps an inline quote's words and drops other templates and references", () => {
    const s = "Consensus for {{tq|the second wording}}.{{efn|a note}}<ref>a source</ref>";
    expect(closingExcerpt(s, { avoid })?.text).toBe("Consensus for the second wording.");
  });

  it("reads links as their words", () => {
    const quote = (s: string) => closingExcerpt(s)?.text;
    expect(quote("Keep [[Lead section|the lead]] as [[it]] is.")).toBe("Keep the lead as it is.");
    expect(quote("Per [https://a.example/x the 2020 source] it stays [https://b.example] here.")).toBe(
      "Per the 2020 source it stays here.",
    );
    expect(quote("Keep it <ref name=a/>as<ref>A source.</ref> it is, <b>today</b>.")).toBe("Keep it as it is, today .");
  });

  it("caps the excerpt's length", () => {
    const long = `'''${Array.from({ length: 80 }, (_, i) => `word${i}`).join(" ")}.'''`;
    const e = closingExcerpt(long, { avoid });
    expect(e?.text.split(/\s+/).length).toBeLessThanOrEqual(50);
    expect(e?.text.endsWith("…")).toBe(true);
    expect(e?.cut).toBe(true);
    expect(closingExcerpt(long, { avoid, maxWords: 5 })?.text).toBe("word0 word1 word2 word3 word4…");
  });

  it("a statement that is only a signature gives nothing", () => {
    expect(closingExcerpt("[[User:Quillmoss|Quillmoss]] 10:00, 3 March 2021 (UTC)", { avoid })).toBeNull();
  });
});

describe("withoutSignature", () => {
  it("cuts the signature, not a user the closer cited earlier", () => {
    const s =
      "Per [[User:Fernwick|Fernwick]]'s summary, consensus to keep. [[User:Quillmoss|Q]] 10:00, 3 March 2021 (UTC)";
    expect(withoutSignature(s)).toContain("consensus to keep.");
    expect(withoutSignature(s)).not.toContain("Quillmoss");
    expect(withoutSignature(s)).toContain("Fernwick");
  });

  it("leaves a statement with no signature as it is", () => {
    expect(withoutSignature("Consensus to keep.")).toBe("Consensus to keep.");
  });

  it("cuts a signature with a user link and a talk link whole", () => {
    const s =
      "There is consensus to keep the wording. [[User:Quillmoss|Quillmoss]] ([[User talk:Quillmoss|talk]]) 10:00, 3 March 2021 (UTC)";
    expect(withoutSignature(s).trim()).toBe("There is consensus to keep the wording.");
    expect(closingExcerpt(s)?.text).toBe("There is consensus to keep the wording.");
  });

  it("with no timestamp, cuts nothing, even after a user link", () => {
    const s = "Per [[User:Fernwick|Fernwick]], there is consensus to keep the wording.";
    expect(withoutSignature(s)).toBe(s);
  });
});
