import { sameCharacterPairs, unspacedLanguage } from "./opening-readers.js";
import { stripLead } from "./wikitext-parser.js";

/**
 * The editions whose copulas this module carries; English, German, Spanish and French also have stop words.
 * Hebrew and Arabic are here for definitionHead on a single sentence: their leads are read by openingDefinition,
 * since their sentences end without a capital after the stop.
 */
export type WordingLanguage = "en" | "de" | "es" | "fr" | "it" | "pt" | "nl" | "pl" | "ru" | "uk" | "he" | "ar";

/**
 * The verbs a definitional sentence turns on, per language. Each is matched as
 * whole words without regard to case, and where two start at the same place
 * the longer wins, so "bezeichnet man" is read before "bezeichnet".
 *
 * Besides the copulas, each list holds the naming verbs leads in that language
 * use instead: "Unter dem Begriff Konjunktur versteht man …", "Se denomina
 * anarquismo a …", "On appelle anarchisme …". In the last two the subject
 * follows the verb; see definitionalSentence.
 *
 * Russian and Ukrainian leads define with a dash ("Анархизм — политическая
 * философия"), Polish with a dash or "jest"/"to", and Hebrew and Arabic with
 * the pronoun that serves as a copula ("הציונות היא…", "الصهيونية هي…").
 */
export const DEFINITION_COPULAS: Readonly<Record<WordingLanguage, readonly string[]>> = {
  en: ["is", "was", "are", "were", "refers to", "describes", "denotes"],
  de: ["ist", "war", "sind", "waren", "bezeichnet", "bezeichnet man", "versteht man"],
  es: ["es", "fue", "son", "era", "se denomina", "se llama"],
  fr: ["est", "était", "sont", "désigne", "on appelle"],
  it: [
    "è",
    "era",
    "sono",
    "erano",
    "fu",
    "è definito come",
    "è definita come",
    "viene definito",
    "viene definita",
    "si intende",
    "indica",
  ],
  pt: ["é", "era", "são", "eram", "foi", "designa", "refere-se a"],
  nl: ["is", "was", "zijn", "waren", "verwijst naar"],
  pl: ["—", "–", "jest", "to", "są", "był", "była", "było"],
  ru: ["—", "это", "является", "являются", "был", "была", "было"],
  uk: ["—", "це", "є", "був", "була", "було"],
  he: ["הוא", "היא", "הם", "הן", "הינו", "הינה", "הנו", "הנה", "היה", "הייתה", "היו"],
  ar: ["هو", "هي", "هم", "هن", "كان", "كانت", "يعد", "تعد", "يعتبر", "تعتبر", "يُعد", "تُعد", "يُعتبر", "تُعتبر"],
};

/**
 * Words too common to tell two wordings apart, per language: articles,
 * prepositions, conjunctions, pronouns and the copulas. contentWords drops
 * them, along with every word of two letters or fewer.
 */
const STOP_WORDS: Readonly<Partial<Record<WordingLanguage, ReadonlySet<string>>>> = {
  en: new Set(
    "the and for with from that this was are were been its which who their his her they she has have had not but also".split(
      " ",
    ),
  ),
  de: new Set(
    "der die das des dem den ein eine einer eines einem einen und oder von vom mit als auf aus bei für ist war sind waren wird werden wurde nicht auch sich sie dass zum zur".split(
      " ",
    ),
  ),
  es: new Set("los las una unos unas del por para con como que fue son era sus pero más".split(" ")),
  fr: new Set("les une des est était sont été par pour avec comme que qui ses son sur dans pas aux".split(" ")),
};

/** Articles a title can open with, skipped when picking the word that names the subject. */
const ARTICLES = new Set("the der die das el la los las le les".split(" "));

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** Lowercase with diacritics removed, so "Économie" and "economie" compare equal. */
function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function supported(lang: string): lang is WordingLanguage {
  return Object.hasOwn(DEFINITION_COPULAS, lang);
}

/**
 * The words that carry a phrase's meaning: runs of letters and digits,
 * lowercased, longer than two characters, and not among `lang`'s stop words
 * (English by default; a language without a list, such as Italian or Hebrew,
 * keeps every word that long).
 */
export function contentWords(text: string, options: { lang?: string } = {}): Set<string> {
  const lang = options.lang ?? "en";
  const stop = supported(lang) ? STOP_WORDS[lang] : undefined;
  const words = new Set<string>();
  for (const [word] of text.toLowerCase().matchAll(/[\p{L}\p{N}]+/gu)) {
    if (word.length > 2 && !stop?.has(word)) words.add(word);
  }
  return words;
}

/**
 * Whether two phrases are the same wording: each shares at least `threshold`
 * (default 0.8) of its content words with the other. The test runs both ways
 * because a one-sided one reads "is a planet" as matching "is a dwarf planet":
 * every word of the first is in the second, but the second's "dwarf" is not in
 * the first. Phrases with no content words match only when their text is the
 * same once case and whitespace are ignored.
 *
 * In Chinese and Japanese (`lang` "zh" or "ja"), written without spaces, the
 * same test runs on character pairs instead of words: see sameCharacterPairs.
 */
export function sameWording(a: string, b: string, options: { lang?: string; threshold?: number } = {}): boolean {
  if (options.lang !== undefined && unspacedLanguage(options.lang)) return sameCharacterPairs(a, b, options);
  const threshold = options.threshold ?? 0.8;
  const wordsA = contentWords(a, options);
  const wordsB = contentWords(b, options);
  if (wordsA.size === 0 || wordsB.size === 0) {
    const plain = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
    return wordsA.size === wordsB.size && plain(a) === plain(b);
  }
  let shared = 0;
  for (const word of wordsA) if (wordsB.has(word)) shared++;
  return shared / wordsA.size >= threshold && shared / wordsB.size >= threshold;
}

/**
 * Openings a definitional sentence can have besides "Subject is …", read only
 * when asked for with `also`. Each is read only where the sentence would
 * otherwise not be read at all, so asking for one never changes the head of a
 * sentence that is read without it.
 *
 * - `"alias"`: the subject is named only in a parenthetical before the verb,
 *   as an alternative name: "New Nationalism (or neo-nationalism) is a type
 *   of nationalism …" on the page Neo-nationalism. Any language.
 * - `"derived"`: the sentence opens, after an article at most, with a word
 *   that has all of the subject word but its last letter, such as the "-ist"
 *   beside an "-ism", and the copula follows within three more words:
 *   "Fascist movements in Europe were the set of …" on the page Fascism in
 *   Europe. English, and subject words of six letters or more. A derived
 *   word later in the sentence does not count ("Both fascist Italy and Nazi
 *   Germany were allied …"), nor a copula in a clause of its own ("Fascists
 *   believe that liberal democracy is obsolete"). A sentence about the
 *   subject's adherents is read as one about the subject: "Bundists were
 *   active in …" on the page Bundism.
 * - `"verb"`: the sentence has no copula, and opens with the page's title
 *   followed directly by a verb in the third person singular:
 *   "Ecofeminism integrates feminism and political ecology." English. The
 *   verb is told by its ending, so a plural noun in its place is misread:
 *   "Ecofeminism studies show …" would give "studies show …". The head
 *   starts at the verb, since the verb is what the sentence says.
 *
 * These all take a sentence as defining its subject on weaker grounds than a
 * copula after the subject's name, which is why none is read by default.
 */
export type DefinitionOpening = "alias" | "derived" | "verb";

/** Every opening `also` takes. */
export const DEFINITION_OPENINGS: readonly DefinitionOpening[] = ["alias", "derived", "verb"];

export interface DefinitionOptions {
  /**
   * The edition's language: "en" (default), "de", "es", "fr", "it", "pt", "nl", "pl", "ru", "uk", "he" or "ar".
   * For "he", "ar", "zh", "ja", "fa" and "tr" leads, use openingDefinition.
   */
  lang?: string;
  /** Verbs to use in place of the language's list, for an edition this module has none for. */
  copulas?: readonly string[];
  /** Further openings to read where the sentence is otherwise not read; see DefinitionOpening. None by default. */
  also?: readonly DefinitionOpening[];
}

function copulaPattern(options: DefinitionOptions): RegExp {
  const lang = options.lang ?? "en";
  const copulas = options.copulas ?? (supported(lang) ? DEFINITION_COPULAS[lang] : undefined);
  if (!copulas?.length) {
    throw new RangeError(
      `No copulas for language "${lang}". Pass options.copulas, or use one of ${Object.keys(DEFINITION_COPULAS).join(", ")}.`,
    );
  }
  const alternatives = [...copulas]
    .sort((a, b) => b.length - a.length)
    .map((verb) => verb.trim().split(/\s+/).map(escapeRegExp).join("\\s+"));
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives.join("|")})(?![\\p{L}\\p{N}])`, "iu");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The sentence with each parenthetical removed, nested ones with it:
 * etymologies and pronunciations, which can hold copulas of their own.
 * Parentheses are paired in one scan, so deep nesting takes linear time; an
 * unpaired one stays.
 */
function withoutParentheticals(sentence: string): string {
  return splitParentheticals(sentence).clean;
}

const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * The sentence without its parentheticals, and each one removed with how much
 * of the cleaned sentence came before it.
 */
function splitParentheticals(sentence: string): { clean: string; removed: { text: string; before: number }[] } {
  const closeOf = new Map<number, number>();
  const opens: number[] = [];
  for (let i = 0; i < sentence.length; i++) {
    if (sentence[i] === "(") opens.push(i);
    else if (sentence[i] === ")" && opens.length > 0) closeOf.set(opens.pop() as number, i);
  }
  let out = "";
  let at = 0;
  const removed: { text: string; before: number }[] = [];
  for (const [open, close] of [...closeOf].sort((a, b) => a[0] - b[0])) {
    if (open < at) continue;
    out += `${sentence.slice(at, open)} `;
    removed.push({ text: sentence.slice(open + 1, close), before: tidy(out).length });
    at = close + 1;
  }
  return { clean: tidy(out + sentence.slice(at)), removed };
}

/** The title word a definitional sentence has to name: the first word of three letters or more that is not an article, disambiguation removed. */
function subjectWord(title: string): string {
  const words = [...fold(withoutParentheticals(title)).matchAll(/[\p{L}\p{N}]+/gu)].map(([word]) => word);
  return words.find((word) => word.length >= 3 && !ARTICLES.has(word)) ?? words[0] ?? "";
}

function names(text: string, subject: string): boolean {
  if (!subject) return false;
  const folded = fold(text);
  if (subject.length >= 4) return folded.includes(subject);
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(subject)}(?![\\p{L}\\p{N}])`, "u").test(folded);
}

/** How many words after the verb the subject may sit when it follows the verb: "ist der Anarchismus", "se denomina anarquismo". */
const SUBJECT_AFTER_VERB_WORDS = 3;

interface DefinitionParts {
  /** The text after the verb, parentheticals removed. */
  after: string;
  /** Where the definition starts in `after`: past the subject when it follows the verb. */
  headStart: number;
}

/**
 * Splits a sentence at its first copula, and says whether it defines the
 * subject: the subject is named before the verb ("Anarchism is …", "Unter dem
 * Begriff Konjunktur versteht man …") or, outside English, within a few words
 * after it, as German word order puts it after an opening phrase ("Im engeren
 * Sinn ist der Anarchismus …") and Spanish and French naming verbs do.
 */
/** Participles after an English copula that make the sentence about the subject's origin or name, not a definition. */
const NOT_DEFINING = /^\s*(?:derived|based|named|pronounced|taken|borrowed)\s+(?:from|on|upon|after|for|as)\b/i;

/** What a definitional sentence is read against: the page's title, and the word of it the sentence has to name. */
interface Subject {
  word: string;
  /** The title's words, folded, disambiguation removed. */
  title: string[];
}

function subjectOf(title: string): Subject {
  return {
    word: subjectWord(title),
    title: [...fold(withoutParentheticals(title)).matchAll(/[\p{L}\p{N}]+/gu)].map(([word]) => word),
  };
}

/** The shortest subject word a derived form is read for: "fascis-" of "fascism" tells more than "wor-" of "work". */
const DERIVED_SUBJECT_LETTERS = 6;

/** How many words may stand between a derived subject and the copula: "Fascist movements in Europe were". */
const DERIVED_PHRASE_WORDS = 3;
/** Words that open a clause of their own, so that a copula after one is not the sentence's: "Fascists believe that liberal democracy is obsolete". */
const CLAUSE_WORDS = new Set(
  "that which who whose what how when where why whether if because while although it they".split(" "),
);

/**
 * Whether the text before the verb is a short phrase that opens, after an article at most, with a word that
 * has all of the subject word but its last letter: no more than three further words, none of them opening a
 * clause, and no comma, semicolon or colon.
 */
function opensWithDerived(text: string, subject: string): boolean {
  if (subject.length < DERIVED_SUBJECT_LETTERS || /[,;:]/.test(text)) return false;
  const words = [...fold(text).matchAll(/[\p{L}\p{N}]+/gu)].map(([word]) => word);
  if (ARTICLES.has(words[0] ?? "")) words.shift();
  const [first, ...rest] = words;
  if (!first?.startsWith(subject.slice(0, -1))) return false;
  return rest.length <= DERIVED_PHRASE_WORDS && !rest.some((word) => CLAUSE_WORDS.has(word));
}

/**
 * Words ending in "s" that can follow a subject and are not a verb in the third person singular: adverbs,
 * prepositions, conjunctions and determiners.
 */
const NOT_A_VERB = new Set(
  "always sometimes perhaps thus nevertheless nonetheless besides towards afterwards across versus plus minus unless less as whereas this its his".split(
    " ",
  ),
);

/**
 * Where the text after the title starts, when the sentence opens with the title (after an article at most) and
 * a third-person-singular verb follows it directly: lowercase letters ending in "s" but not "ss", with another
 * word after it. Null otherwise.
 */
function verbAfterTitle(clean: string, title: readonly string[]): number | null {
  if (title.length === 0) return null;
  const words = [...clean.matchAll(/[\p{L}\p{N}]+/gu)];
  const start = fold(words[0]?.[0] ?? "") !== title[0] && ARTICLES.has(fold(words[0]?.[0] ?? "")) ? 1 : 0;
  if (words.length < start + title.length + 2) return null;
  for (let i = 0; i < title.length; i++) if (fold(words[start + i][0]) !== title[i]) return null;
  const last = words[start + title.length - 1];
  const end = (last.index ?? 0) + last[0].length;
  const verb = words[start + title.length];
  // Only whitespace between the title and the verb: a comma, an apostrophe or a hyphen makes it something else.
  if (!/^\s+$/.test(clean.slice(end, verb.index))) return null;
  const word = verb[0];
  if (!/^\p{Ll}{2,}s$/u.test(word) || word.endsWith("ss") || NOT_A_VERB.has(word)) return null;
  return end;
}

function splitDefinition(
  sentence: string,
  subject: Subject | undefined,
  copula: RegExp,
  lang: string,
  also: readonly DefinitionOpening[] = [],
): DefinitionParts | null {
  const { clean, removed } = splitParentheticals(sentence);
  const verb = copula.exec(clean);
  if (!verb) {
    // No copula at all: the title and another verb, when asked for.
    if (lang !== "en" || subject === undefined || !also.includes("verb")) return null;
    const at = verbAfterTitle(clean, subject.title);
    return at === null ? null : { after: clean.slice(at), headStart: 0 };
  }
  const after = clean.slice(verb.index + verb[0].length);
  // A passive "is derived from", "is based on" or "is named after" tells where the subject comes from, not what it is.
  if (lang === "en" && NOT_DEFINING.test(after)) return null;
  const before = clean.slice(0, verb.index);
  if (subject === undefined || names(before, subject.word)) return { after, headStart: 0 };
  // The subject is not named before the verb. Outside English it can follow the verb, and is read there first,
  // as it is without `also`: an opening asked for is tried only where the sentence would not be read at all.
  if (lang !== "en") {
    const words = [...after.matchAll(/\S+/g)].slice(0, SUBJECT_AFTER_VERB_WORDS);
    const at = words.find(([word]) => names(word, subject.word));
    if (at) return { after, headStart: (at.index ?? 0) + at[0].length };
  }
  if (
    also.includes("alias") &&
    removed.some((parenthetical) => parenthetical.before <= verb.index && names(parenthetical.text, subject.word))
  )
    return { after, headStart: 0 };
  return lang === "en" && also.includes("derived") && opensWithDerived(before, subject.word)
    ? { after, headStart: 0 }
    : null;
}

/** Words that end in "." without ending a sentence. A single letter followed by "." (an initial, "z. B.") never ends one either. */
const ABBREVIATIONS = new Set("ca approx bzw vgl sog st dr mr mrs ms jr sr nr chr sra mme mlle".split(" "));
/** Era abbreviations written with stops, at the end of the text so far: "B.C.", "B.C.E.", "A.D.", "C.E.". */
const ERA = /(?:^|[^\p{L}.])(?:B\.C\.(?:E\.)?|A\.D\.|C\.E\.)$/u;

/**
 * The sentences of one line of prose. A sentence ends at ".", "!" or "?"
 * outside brackets when whitespace and a capital, digit, quotation mark or
 * opening bracket follow, unless the word before the stop is an abbreviation
 * or a single letter, or, in German, a number: "14. März" is a date.
 */
function sentences(line: string, lang: string): string[] {
  const out: string[] = [];
  let start = 0;
  let depth = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "(" || c === "[") depth++;
    else if ((c === ")" || c === "]") && depth > 0) depth--;
    if (depth > 0 || (c !== "." && c !== "!" && c !== "?")) continue;
    const next = /^\s+(?=[\p{Lu}\p{N}"'“„«‚(¿¡])/u.exec(line.slice(i + 1, i + 3));
    if (!next) continue;
    if (c === ".") {
      let wordStart = i;
      while (wordStart > start && LETTER_OR_DIGIT.test(line[wordStart - 1])) wordStart--;
      const word = line.slice(wordStart, i);
      // An era abbreviation ends a sentence when a capitalised word follows ("… third century B.C. The
      // stoics …"); other initials ("U.S. Army", "z. B.") don't. "A.D." before a year is followed by a digit.
      if (
        word.length === 1 &&
        /\p{L}/u.test(word) &&
        !(ERA.test(line.slice(start, i + 1)) && /^\s+\p{Lu}/u.test(line.slice(i + 1, i + 3)))
      )
        continue;
      if (ABBREVIATIONS.has(word.toLowerCase())) continue;
      if (lang === "de" && /^\d+$/.test(word)) continue;
    }
    out.push(line.slice(start, i + 1).trim());
    start = i + 1 + next[0].length;
    i = start - 1;
  }
  const rest = line.slice(start).trim();
  if (rest) out.push(rest);
  return out;
}

/**
 * The sentence of a page's lead that defines its subject: the first sentence
 * of the lead's prose that names the subject before its copula, as
 * "Anarchism is a political philosophy …" does and "There are many types and
 * traditions of anarchism" does not. Null when no sentence of the lead does.
 *
 * The lead is read as `stripLead` strips it, so the sentence is the text a
 * sentence event or `claimHistory` sees, with whitespace runs as single
 * spaces (which claimHistory's matching ignores). Lines that open with list,
 * indent or table markup are skipped, which drops old plain-text hatnotes
 * such as ":For other uses, see …".
 *
 * The subject is the title's first word of three letters or more that is not
 * an article, with any "(disambiguation)" removed, compared without regard to
 * case or accents and anywhere in the text before the copula, so leads that
 * open with an article or a phrase still count: "L'anarchisme … est",
 * "La oligarquía, del griego …, es", "Unter dem Begriff Konjunktur versteht
 * man". In German, Spanish and French the subject may instead follow the verb
 * by up to three words: German puts the verb second after an opening phrase,
 * and naming verbs such as "se denomina" and "on appelle" come first.
 * Parentheticals are ignored when looking for the copula.
 *
 * `also` reads further openings (see DefinitionOpening): a subject named only
 * in a parenthetical, a sentence that opens with a word derived from the
 * subject, or the title followed by a verb that is not a copula. A sentence
 * read without `also` is read the same with it, but the lead is searched in
 * order, so an earlier sentence that only `also` reads is returned in place
 * of a later one that is read without it.
 */
export function definitionalSentence(wikitext: string, title: string, options: DefinitionOptions = {}): string | null {
  const lang = options.lang ?? "en";
  const subject = subjectOf(title);
  const copula = copulaPattern(options);
  for (const prose of leadParagraphs(wikitext)) {
    if (!LETTER_OR_DIGIT.test(prose) || /^[:*#;|!{]/.test(prose)) continue;
    for (const sentence of sentences(prose, lang)) {
      if (splitDefinition(sentence, subject, copula, lang, options.also)) return sentence;
    }
  }
  return null;
}

/**
 * Lines that are one italic span, such as an old image caption ("''This photo of Pluto, taken with the
 * Hubble Space Telescope, is currently our best view…''") or a plain-text hatnote. An opening sentence
 * never is: it leads with the bold subject. A line with italics inside ("''Moby-Dick'' is a novel…
 * ''The Whale''") stays.
 */
const ITALIC_LINE = /^[ \t]*''(?!')(?:(?!'').)*''[ \t]*\r?$/gm;

/**
 * The lead's paragraphs as a reader sees them, each on one line, with list, indent and table lines
 * kept as lines of their own. A single line break inside a paragraph renders as a space, and early
 * pages wrapped their prose at about 40 characters, so reading line by line cut Anarchism's 2003
 * opening to "Anarchism is a generic name given". Italic-only lines (captions, hatnotes) are left
 * out before the lines are joined, so one is never read into the sentence after it.
 */
export function leadParagraphs(wikitext: string): string[] {
  const out: string[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length > 0) out.push(paragraph.join(" "));
    paragraph = [];
  };
  for (const raw of stripLead(wikitext.replace(ITALIC_LINE, "")).split("\n")) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) {
      flush();
    } else if (/^[:*#;|!{]/.test(line)) {
      flush();
      out.push(line);
    } else {
      paragraph.push(line);
    }
  }
  flush();
  return out;
}

/** A word without the hyphens and apostrophes at its ends; those inside it stay. */
function trimJoiners(word: string): string {
  const joiner = (c: string) => c === "-" || c === "'" || c === "’";
  let start = 0;
  let end = word.length;
  while (start < end && joiner(word[start])) start++;
  while (end > start && joiner(word[end - 1])) end--;
  return word.slice(start, end);
}

/** How many words definitionHead keeps. */
const HEAD_WORDS = 12;

/**
 * The defining phrase of a definitional sentence: the dozen words after its
 * first copula, lowercased, with parentheticals and punctuation removed (a
 * hyphen or apostrophe inside a word stays). "Pluto (minor-planet number
 * 134340) is a dwarf planet in the Kuiper belt, …" gives "a dwarf planet in
 * the kuiper belt a ring of bodies beyond the". Null when the sentence has no
 * copula. With `title`, the sentence also has to name the subject as
 * definitionalSentence requires, and a subject that follows the verb is
 * skipped, so "Se denomina anarquismo a la filosofía …" gives "a la filosofía
 * …"; without it, such a subject is part of the head.
 *
 * With `title` and `also`, a sentence that would give null is read by the
 * openings asked for (see DefinitionOpening); for `"verb"` the head starts at
 * the verb: "Ecofeminism integrates feminism and political ecology." gives
 * "integrates feminism and political ecology". A sentence that gives a head
 * without `also` gives the same head with it.
 *
 * Compare heads with sameWording to tell whether a definition changed.
 */
export function definitionHead(sentence: string, options: DefinitionOptions & { title?: string } = {}): string | null {
  const parts = splitDefinition(
    sentence,
    options.title === undefined ? undefined : subjectOf(options.title),
    copulaPattern(options),
    options.lang ?? "en",
    options.also,
  );
  if (!parts) return null;
  const words = parts.after
    .slice(parts.headStart)
    .split(/\s+/)
    .map((word) => trimJoiners(word.toLowerCase().replace(/[^\p{L}\p{N}'’-]+/gu, "")))
    .filter(Boolean)
    .slice(0, HEAD_WORDS);
  return words.length > 0 ? words.join(" ") : null;
}
