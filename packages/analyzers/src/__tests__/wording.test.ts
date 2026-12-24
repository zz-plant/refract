import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  contentWords,
  DEFINITION_OPENINGS,
  type DefinitionOpening,
  definitionalSentence,
  definitionHead,
  leadParagraphs,
  sameWording,
} from "../wording.js";

/** Trimmed lead sections of Wikipedia revisions (CC BY-SA 4.0), named by edition, title and revision ID. */
const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf-8");

describe("sameWording", () => {
  it("needs each phrase to share 80% of its content words with the other", () => {
    expect(sameWording("is a dwarf planet in the Kuiper belt", "was a dwarf planet in the Kuiper belt")).toBe(true);
    // One-sided, every word of the first is in the second.
    expect(sameWording("is a planet", "is a dwarf planet")).toBe(false);
    expect(sameWording("is a dwarf planet", "is a planet")).toBe(false);
  });

  it("takes a threshold", () => {
    expect(sameWording("a political philosophy and movement", "a political philosophy", { threshold: 0.6 })).toBe(true);
  });

  it("drops the stop words of the language it is given", () => {
    expect([...contentWords("Der Anarchismus ist eine politische Ideenlehre", { lang: "de" })]).toEqual([
      "anarchismus",
      "politische",
      "ideenlehre",
    ]);
    expect([...contentWords("L'anarchisme est une idéologie", { lang: "fr" })]).toEqual(["anarchisme", "idéologie"]);
  });

  it("compares phrases without content words by their text", () => {
    expect(sameWording("is a", "Is  a")).toBe(true);
    expect(sameWording("is a", "was a")).toBe(false);
  });
});

describe("definitionalSentence on real leads", () => {
  it("finds English Wikipedia's Anarchism definition", () => {
    const sentence = definitionalSentence(fixture("en-anarchism-1387138923-lead.wiki"), "Anarchism");
    expect(sentence).toBe(
      "Anarchism is a political philosophy and movement that seeks to abolish all institutions that perpetuate authority, coercion, or hierarchy, primarily targeting the state and capitalism.",
    );
    expect(definitionHead(sentence as string)).toBe(
      "a political philosophy and movement that seeks to abolish all institutions that",
    );
  });

  it("finds German Wikipedia's Anarchismus definition past the file at the top of its lead", () => {
    const sentence = definitionalSentence(fixture("de-anarchismus-270500816-lead.wiki"), "Anarchismus", { lang: "de" });
    expect(sentence).toMatch(/^Anarchismus \(abgeleitet von .*\) ist eine politische Ideenlehre und Philosophie, /);
    expect(definitionHead(sentence as string, { lang: "de" })).toBe(
      "eine politische ideenlehre und philosophie die herrschaft von menschen über menschen und",
    );
  });

  it("finds Spanish Wikipedia's Anarquismo definition, which opens with an article", () => {
    const sentence = definitionalSentence(fixture("es-anarquismo-176196524-lead.wiki"), "Anarquismo", { lang: "es" });
    expect(sentence).toMatch(/^El anarquismo es una filosofía política que busca abolir /);
    expect(definitionHead(sentence as string, { lang: "es" })).toBe(
      "una filosofía política que busca abolir todas las instituciones que perpetúan la",
    );
  });

  it("finds French Wikipedia's Anarchisme definition, its subject after an elided article", () => {
    const sentence = definitionalSentence(fixture("fr-anarchisme-241510641-lead.wiki"), "Anarchisme", { lang: "fr" });
    expect(sentence).toMatch(/^L'anarchisme , ou pensée libertaire, ou parfois acratisme, est une idéologie /);
    expect(definitionHead(sentence as string, { lang: "fr" })).toBe(
      "une idéologie et un mouvement politique qui regroupe plusieurs courants de philosophie",
    );
  });

  it("reads a German naming verb, with the subject inside an opening phrase", () => {
    const sentence = definitionalSentence(fixture("de-konjunktur-270138150-lead.wiki"), "Konjunktur", { lang: "de" });
    expect(sentence).toMatch(/^Unter dem Begriff Konjunktur versteht man die gesamtwirtschaftliche Lage, /);
    expect(definitionHead(sentence as string, { lang: "de" })).toMatch(/^die gesamtwirtschaftliche lage besonders /);
  });

  it("finds Pluto's definition once the infobox above it is stripped", () => {
    expect(definitionalSentence(fixture("pluto-1387362520-lead.wiki"), "Pluto (dwarf planet)")).toBe(
      "Pluto (minor-planet number 134340) is a dwarf planet in the Kuiper belt, a ring of bodies beyond the orbit of Neptune.",
    );
  });
});

describe("definitionalSentence", () => {
  it("skips a sentence that does not name the subject before its verb", () => {
    // The shape a lead took when the stripper lost it and the first prose came from a later section.
    const lead =
      "There are many types and traditions of anarchism, not all of which are mutually exclusive. Anarchism is a political philosophy.";
    expect(definitionalSentence(lead, "Anarchism")).toBe("Anarchism is a political philosophy.");
  });

  it("skips plain-text hatnotes and lists", () => {
    const lead =
      ":For other uses, see Anarchy.\n* Anarchism is a list item.\n'''Anarchism''' is a political philosophy.";
    expect(definitionalSentence(lead, "Anarchism")).toBe("Anarchism is a political philosophy.");
  });

  it("stays linear on deeply nested parentheses", () => {
    const start = performance.now();
    const sentence = `Pluto ${"(".repeat(20000)}is${")".repeat(20000)} is a dwarf planet.`;
    expect(definitionHead(sentence)).toBe("a dwarf planet");
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("ignores copulas inside parentheticals", () => {
    const lead = "'''Mutualism''' (which is to say, reciprocity) is an anarchist school of thought.";
    expect(definitionHead(definitionalSentence(lead, "Mutualism (economic theory)") as string)).toBe(
      "an anarchist school of thought",
    );
  });

  it("does not split at an initial, an abbreviation or a German date", () => {
    expect(definitionalSentence("Pluto was named by J. Smith. It is small.", "Pluto")).toBe(
      "Pluto was named by J. Smith.",
    );
    expect(
      definitionalSentence("'''Anna Muster''' (* 14. März 1900) war eine Malerin. Sie lebte in Ulm.", "Anna Muster", {
        lang: "de",
      }),
    ).toBe("Anna Muster (* 14. März 1900) war eine Malerin.");
  });

  it("accepts a subject just after the verb outside English", () => {
    const de = "Im engeren Sinn ist der Anarchismus eine Ideenlehre.";
    expect(definitionalSentence(de, "Anarchismus", { lang: "de" })).toBe(de);
    expect(definitionHead(de, { lang: "de", title: "Anarchismus" })).toBe("eine ideenlehre");
    const es = "Se denomina anarquismo a la filosofía que busca abolir el Estado.";
    expect(definitionalSentence(es, "Anarquismo", { lang: "es" })).toBe(es);
    expect(definitionHead(es, { lang: "es", title: "Anarquismo" })).toBe("a la filosofía que busca abolir el estado");
    const fr = "On appelle anarchisme une philosophie politique.";
    expect(definitionalSentence(fr, "Anarchisme", { lang: "fr" })).toBe(fr);
    // English keeps to subject-before-verb.
    expect(definitionalSentence("Here is anarchism, a philosophy.", "Anarchism")).toBeNull();
  });

  it("returns null when no sentence of the lead defines the subject", () => {
    expect(definitionalSentence("It orbits the Sun.\n\n== Orbit ==\nPluto is far.", "Pluto")).toBeNull();
  });

  it("takes copulas for a language it has none for, and refuses one without them", () => {
    expect(definitionalSentence("Anarkism är en politisk filosofi.", "Anarkism", { lang: "sv", copulas: ["är"] })).toBe(
      "Anarkism är en politisk filosofi.",
    );
    expect(() => definitionalSentence("Anarkism är en filosofi.", "Anarkism", { lang: "sv" })).toThrow(RangeError);
  });

  it("carries copulas for Italian, Portuguese, Dutch, Polish, Russian, Ukrainian, Hebrew and Arabic", () => {
    expect(definitionHead("L'anarchismo è una filosofia politica.", { lang: "it", title: "Anarchismo" })).toBe(
      "una filosofia politica",
    );
    expect(definitionHead("O anarquismo é uma filosofia política.", { lang: "pt", title: "Anarquismo" })).toBe(
      "uma filosofia política",
    );
    expect(definitionalSentence("'''Pluto''' is een dwergplaneet. Hij is klein.", "Pluto", { lang: "nl" })).toBe(
      "Pluto is een dwergplaneet.",
    );
    expect(definitionHead("Anarchizm – ideologia polityczna.", { lang: "pl", title: "Anarchizm" })).toBe(
      "ideologia polityczna",
    );
    expect(definitionHead("Анархизм — политическая философия.", { lang: "ru", title: "Анархизм" })).toBe(
      "политическая философия",
    );
    expect(definitionHead("Анархізм — політична філософія.", { lang: "uk", title: "Анархізм" })).toBe(
      "політична філософія",
    );
    expect(definitionHead("הציונות היא תנועה לאומית.", { lang: "he", title: "ציונות" })).toBe("תנועה לאומית");
    expect(definitionHead("الصهيونية هي حركة سياسية.", { lang: "ar", title: "صهيونية" })).toBe("حركة سياسية");
  });
});

describe("definitionHead", () => {
  it("keeps the dozen words after the copula, without parentheticals or punctuation", () => {
    expect(
      definitionHead(
        "Pluto (minor-planet designation: 134340 Pluto) is a dwarf planet in the Kuiper belt, a ring of bodies beyond Neptune.",
      ),
    ).toBe("a dwarf planet in the kuiper belt a ring of bodies beyond");
  });

  it("reads the longer of two verbs that start at the same place", () => {
    expect(definitionHead("Als Anarchismus bezeichnet man eine Ideenlehre.", { lang: "de" })).toBe("eine ideenlehre");
  });

  it("returns null without a copula, or when a title is given and the sentence does not name it", () => {
    expect(definitionHead("No copula here at all")).toBeNull();
    expect(definitionHead("There are many types of anarchism.", { title: "Anarchism" })).toBeNull();
  });
});

describe("sentence ends and non-defining copulas", () => {
  it("ends a sentence after an era abbreviation followed by a capital, and not after other initials", () => {
    const stoicism =
      "'''Stoicism''' was a school of [[Hellenistic philosophy]] founded in Athens in the early third century B.C. The stoics considered destructive emotions to be errors of judgment.";
    expect(definitionalSentence(stoicism, "Stoicism")).toBe(
      "Stoicism was a school of Hellenistic philosophy founded in Athens in the early third century B.C.",
    );
    // An initialism mid-sentence, and "A.D." before a year, still don't end one.
    expect(
      definitionalSentence("'''Fort Knox''' is a U.S. Army installation in Kentucky. It holds gold.", "Fort Knox"),
    ).toBe("Fort Knox is a U.S. Army installation in Kentucky.");
    expect(
      definitionalSentence("'''Pompeii''' was a city buried in A.D. 79 by Vesuvius. It lay near Naples.", "Pompeii"),
    ).toBe("Pompeii was a city buried in A.D. 79 by Vesuvius.");
  });

  it("skips sentences about where the subject or its name comes from", () => {
    const lead =
      "The word '''anarchism''' is derived from the Greek ''anarkhia''.\n\n'''Anarchism''' is a political philosophy that rejects involuntary authority.";
    expect(definitionalSentence(lead, "Anarchism")).toBe(
      "Anarchism is a political philosophy that rejects involuntary authority.",
    );
    expect(definitionHead("Mutualism is based on a labor theory of value.")).toBeNull();
    expect(definitionHead("Pluto is named after the Roman god of the underworld.")).toBeNull();
    // A participle that is part of a definition stays.
    expect(definitionHead("A sonnet is a poem based on fourteen lines.")).toBe("a poem based on fourteen lines");
  });
});

describe("further openings, read only when asked for", () => {
  const all = { also: DEFINITION_OPENINGS };
  const only = (opening: DefinitionOpening) => ({ also: [opening] });

  it("reads none of them by default", () => {
    for (const [sentence, title] of [
      ["New Nationalism (or neo-nationalism) is a type of nationalism that rose in the mid-2010s.", "Neo-nationalism"],
      ["Fascist movements in Europe were the set of various fascist ideologies.", "Fascism in Europe"],
      ["Ecofeminism integrates feminism and political ecology.", "Ecofeminism"],
    ]) {
      expect(definitionHead(sentence, { title })).toBeNull();
      expect(definitionalSentence(sentence, title)).toBeNull();
    }
  });

  it("alias: a subject named only in a parenthetical before the verb", () => {
    const sentence = "New Nationalism (or neo-nationalism), is a type of nationalism that rose in the mid-2010s.";
    expect(definitionHead(sentence, { title: "Neo-nationalism", ...only("alias") })).toBe(
      "a type of nationalism that rose in the mid-2010s",
    );
    expect(definitionalSentence(sentence, "Neo-nationalism", only("alias"))).toBe(sentence);
    // The other openings do not read it.
    expect(definitionHead(sentence, { title: "Neo-nationalism", also: ["derived", "verb"] })).toBeNull();
    // A parenthetical after the verb names nothing: the sentence is about something else.
    expect(
      definitionHead("Populism is a stance (compare neo-nationalism) that sets the people against an elite.", {
        title: "Neo-nationalism",
        ...only("alias"),
      }),
    ).toBeNull();
    // Outside English too.
    expect(
      definitionHead("Die Herrschaftslosigkeit (auch Anarchismus) ist eine politische Ideenlehre.", {
        title: "Anarchismus",
        lang: "de",
        ...only("alias"),
      }),
    ).toBe("eine politische ideenlehre");
    // A sentence already read by its subject after the verb keeps that head: the subject in a parenthetical
    // before the verb is tried only where nothing else reads the sentence.
    const both = "Im engeren Sinn (auch Anarchismus genannt) ist der Anarchismus eine politische Ideenlehre.";
    const without = definitionHead(both, { title: "Anarchismus", lang: "de" });
    expect(without).toBe("eine politische ideenlehre");
    expect(definitionHead(both, { title: "Anarchismus", lang: "de", ...only("alias") })).toBe(without);
    expect(definitionHead(both, { title: "Anarchismus", lang: "de", also: DEFINITION_OPENINGS })).toBe(without);
  });

  it("derived: a sentence that opens with a word one letter off the subject, the copula close behind", () => {
    const options = { title: "Fascism in Europe", ...only("derived") };
    expect(
      definitionHead("Fascist movements in Europe were the set of various fascist ideologies in Europe.", options),
    ).toBe("the set of various fascist ideologies in europe");
    expect(definitionHead("The Fascist movements were many.", options)).toBe("many");
    // A derived word later in the sentence is not the sentence's subject.
    expect(
      definitionHead("Both fascist Italy (1922-1943) and Nazi Germany (1933-1945) were allied to each other.", options),
    ).toBeNull();
    expect(
      definitionHead(
        "Comparison of the political ideologies of Fascist Italy and Nazi Germany, which were allies.",
        options,
      ),
    ).toBeNull();
    // A copula in a clause of its own, or far from the opening, is not the sentence's.
    expect(
      definitionHead("Fascists believe that liberal democracy is obsolete.", { title: "Fascism", ...only("derived") }),
    ).toBeNull();
    expect(definitionHead("Fascists say it is obsolete.", { title: "Fascism", ...only("derived") })).toBeNull();
    expect(
      definitionHead("Fascist parties of the interwar years in Europe were many.", {
        title: "Fascism",
        ...only("derived"),
      }),
    ).toBeNull();
    expect(definitionHead("Fascists, like others, were many.", { title: "Fascism", ...only("derived") })).toBeNull();
    // A short subject word has no telling stem, and other languages are not read this way.
    expect(definitionHead("Deists were many.", { title: "Deism", ...only("derived") })).toBeNull();
    expect(
      definitionHead("Anarchisten sind Anhänger einer Ideenlehre.", {
        title: "Anarchismus",
        lang: "de",
        ...only("derived"),
      }),
    ).toBeNull();
  });

  it("verb: the title, then a verb in the third person singular, in a sentence with no copula", () => {
    const options = { title: "Ecofeminism", ...only("verb") };
    expect(definitionHead("Ecofeminism integrates feminism and political ecology.", options)).toBe(
      "integrates feminism and political ecology",
    );
    expect(definitionalSentence("Ecofeminism integrates feminism and political ecology.", "Ecofeminism", options)).toBe(
      "Ecofeminism integrates feminism and political ecology.",
    );
    // A parenthetical after the title is passed over, and a title of several words is matched whole.
    expect(
      definitionHead("Buddhist modernism (also called modern Buddhism) consists of new forms of Buddhism.", {
        title: "Buddhist modernism",
        ...only("verb"),
      }),
    ).toBe("consists of new forms of buddhism");
    expect(
      definitionHead("Buddhist thought consists of many schools.", { title: "Buddhist modernism", ...only("verb") }),
    ).toBeNull();
    // Something other than a verb after the title.
    expect(definitionHead("Ecofeminism selva integrates feminism and political ecology.", options)).toBeNull();
    expect(definitionHead("Ecofeminism, to its critics, constitutes a rejection of both.", options)).toBeNull();
    expect(definitionHead("Ecofeminism's roots lie in the 1970s.", options)).toBeNull();
    expect(definitionHead("Ecofeminism always opposed both.", options)).toBeNull();
    expect(definitionHead("Ecofeminism Studies show nothing.", options)).toBeNull();
    expect(definitionHead("Ecofeminism s a movement.", options)).toBeNull();
    // The title has to open the sentence.
    expect(definitionHead("Today ecofeminism integrates feminism and political ecology.", options)).toBeNull();
    // A sentence with a copula is not read this way, whether or not it names the subject.
    expect(definitionHead("Ecofeminist thinkers are many.", options)).toBeNull();
    // Without a title there is no subject to open with.
    expect(definitionHead("Ecofeminism integrates feminism and political ecology.", only("verb"))).toBeNull();
    // English only.
    expect(
      definitionHead("Anarchismus bedeutet Herrschaftslosigkeits.", {
        title: "Anarchismus",
        lang: "de",
        ...only("verb"),
      }),
    ).toBeNull();
  });

  it("verb: misreads a plural noun after the title as a verb, which is why it is not read by default", () => {
    expect(
      definitionHead("Ecofeminism studies show nothing of the kind.", { title: "Ecofeminism", ...only("verb") }),
    ).toBe("studies show nothing of the kind");
  });

  it("leaves unread what is not about the subject, whatever is asked for", () => {
    for (const [sentence, title] of [
      [
        'As both "conservatism" and "liberalism" have had different meanings over time and across countries, the term "liberal conservatism" has been used in quite different senses.',
        "Liberal conservatism",
      ],
      ["The European fascist ideologies present during the 20th century are numerous.", "Fascism in Europe"],
      ["Ecofeminist thinkers draw on the concept of gender to analyse the natural world.", "Ecofeminism"],
      ["Lime (from Arabic and French lim) is a term referring to a citrus fruit.", "Anarcho-syndicalism"],
      ["This is not a real thing.", "Liberal conservatism"],
      ["There are many types and traditions of anarchism.", "Anarchism"],
    ]) {
      expect(definitionHead(sentence, { title, ...all })).toBeNull();
    }
    // A passive about the subject's name stays unread through an alias as it does without one.
    expect(
      definitionHead("New Nationalism (or neo-nationalism) is named after an older movement.", {
        title: "Neo-nationalism",
        ...all,
      }),
    ).toBeNull();
  });

  it("gives the same head, with or without them, for every sentence read without them", () => {
    for (const [sentence, options] of [
      ["Anarchism is a political philosophy and movement that is sceptical of authority.", { title: "Anarchism" }],
      ["Pluto (minor-planet number 134340) is a dwarf planet in the Kuiper belt.", { title: "Pluto" }],
      ["Fascism holds that liberal democracy is obsolete.", { title: "Fascism" }],
      ["Se denomina anarquismo a la filosofía política.", { title: "Anarquismo", lang: "es" }],
      ["Im engeren Sinn ist der Anarchismus eine Ideenlehre.", { title: "Anarchismus", lang: "de" }],
      ["It is a planet.", {}],
    ] as const) {
      const head = definitionHead(sentence, options);
      expect(head).not.toBeNull();
      expect(definitionHead(sentence, { ...options, ...all })).toBe(head);
    }
  });

  it("finds the same sentence in every real lead with them as without", () => {
    for (const [name, lang, title] of [
      ["en-anarchism-1387138923-lead.wiki", "en", "Anarchism"],
      ["pluto-1387362520-lead.wiki", "en", "Pluto"],
      ["de-anarchismus-270500816-lead.wiki", "de", "Anarchismus"],
      ["de-konjunktur-270138150-lead.wiki", "de", "Konjunktur"],
      ["es-anarquismo-176196524-lead.wiki", "es", "Anarquismo"],
      ["fr-anarchisme-241510641-lead.wiki", "fr", "Anarchisme"],
    ]) {
      const without = definitionalSentence(fixture(name), title, { lang });
      expect(without, name).not.toBeNull();
      expect(definitionalSentence(fixture(name), title, { lang, ...all }), name).toBe(without);
    }
  });

  it("returns an earlier sentence that only an opening reads in place of a later one read without it", () => {
    const lead = "Ecofeminism integrates feminism and political ecology. Ecofeminism is a branch of feminism.";
    expect(definitionalSentence(lead, "Ecofeminism")).toBe("Ecofeminism is a branch of feminism.");
    expect(definitionalSentence(lead, "Ecofeminism", only("verb"))).toBe(
      "Ecofeminism integrates feminism and political ecology.",
    );
  });
});

describe("definitionalSentence on captions and wrapped lines", () => {
  it("skips an italic caption line above the definition", () => {
    // Pluto (issue #113): an old image caption came first and was read as the definition.
    const wikitext =
      "''This photo of Pluto, taken with the Hubble Space Telescope, is currently our best view of the planet.''\n\n'''Pluto''' is the ninth planet from the Sun.";
    expect(definitionalSentence(wikitext, "Pluto")).toBe("Pluto is the ninth planet from the Sun.");
  });

  it("keeps a line with italics inside it", () => {
    expect(definitionalSentence("''Moby-Dick'' is an 1851 novel, first published as ''The Whale''.", "Moby-Dick")).toBe(
      "Moby-Dick is an 1851 novel, first published as The Whale.",
    );
  });

  it("reads a sentence wrapped over several lines as one", () => {
    // Anarchism, revision 871060 (2003), saved with Windows line ends and wrapped at about 40 characters.
    const wikitext =
      "[[de:Anarchismus]]\r\n'''Anarchism''' is a generic name given\r\nto theories and movements that call for\r\nthe abolition of [[government]] and other forms of [[authority]].\r\n\r\n=== Anarchism 101 ===\r\n\r\nThe [[anarchy]] sought by most anarchists\r\nis not the absence of [[order]].\r\n";
    expect(definitionalSentence(wikitext, "Anarchism")).toBe(
      "Anarchism is a generic name given to theories and movements that call for the abolition of government and other forms of authority.",
    );
  });
});

describe("leadParagraphs", () => {
  it("joins a paragraph's lines and keeps list lines and blank-line breaks", () => {
    expect(leadParagraphs("'''X''' is a thing\nthat wraps.\n\nA second\nparagraph.\n* a list item\n* another")).toEqual(
      ["X is a thing that wraps.", "A second paragraph.", "* a list item", "* another"],
    );
  });

  it("leaves out italic-only lines before joining", () => {
    expect(leadParagraphs("''For the moon, see X.''\n'''X''' is a planet.")).toEqual(["X is a planet."]);
  });
});
