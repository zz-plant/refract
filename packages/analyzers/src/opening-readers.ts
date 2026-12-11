import { stripLead } from "./wikitext-parser.js";

/**
 * Opening-definition readers for editions definitionalSentence can't read: Hebrew and Arabic, whose sentences end
 * without a capital after the stop (definitionalSentence splits a sentence only before one), Chinese and Japanese,
 * which put no spaces between words, so a copula can't be matched as a whole word, and Persian and Turkish, which
 * put the copula last: Persian's first copula standing as a word ("… است", which a relative clause can follow),
 * Turkish's copular suffix on the last word ("…bir ideolojidir", not a verb's look-alike ending such as
 * "gelmektedir").
 *
 * Each reads the lead as stripLead strips it and takes its first sentence; the sentence defines the subject when
 * the subject is named before its copula (Hebrew "הוא/היא", Arabic "هو/هي", Chinese "是") or topic marker (Japanese
 * "とは/は"), as definitionalSentence requires of the other editions.
 *
 * The head, the defining phrase that tells one version from another, is the twelve words after the copula in
 * Hebrew and Arabic, the last twelve before it in Persian and Turkish (where the genus comes last), and in Chinese
 * and Japanese the first OPENING_HEAD_CHARACTERS letters after it. Compare Chinese and Japanese heads by shared
 * character pairs (sameCharacterPairs, or sameWording with their `lang`) rather than words.
 */

/** The editions read here rather than by definitionalSentence. */
export type OpeningLanguage = "he" | "ar" | "zh" | "ja" | "fa" | "tr";

/** A first sentence that defines its subject, and its defining phrase. */
export interface OpeningDefinition {
  sentence: string;
  head: string;
}

/** A copula, or one that only counts within `within` words of the subject. */
type Copula = RegExp | { re: RegExp; within: number };

interface Reader {
  /** Ends a sentence: the stop and anything a sentence end needs after it. */
  stop: RegExp;
  /**
   * The copula or topic marker, matched after the subject; the head is what follows it. Several are tried in
   * turn, so the first that occurs wins over a later alternative: Chinese "是" before "为", which also opens an
   * alternative name ("又译为安那其主义，是一种…").
   */
  copula: RegExp | Copula[];
  /** Whether the earliest copula in the list wins, rather than the first in list order that occurs at all. */
  earliest?: boolean;
  /** Whether the language writes words with spaces between them. */
  spaced: boolean;
  /** Shortest prose line read, in characters. */
  minLine: number;
  /** What a head drops from its end: a sentence-final copula. */
  tail?: RegExp;
  /** Words that open a subordinate clause: a copula after one belongs to the clause, not to the subject. */
  subordinate?: RegExp;
  /**
   * Whether a sentence with no copula can still define: Arabic's nominal sentence puts the predicate straight
   * after the subject ("الإيثار الفعال فلسفة وحركة اجتماعية…").
   */
  nominal?: boolean;
  /**
   * Whether the copula comes last, after the defining phrase: Persian ("… جنبشی ملی‌گرایانه است") and Turkish,
   * whose copula is a suffix on the last word ("… bir ideolojidir"). The head is then what stands between the
   * subject and the copula, its last words kept, since the genus comes last.
   */
  verbFinal?: boolean;
  /** Words that join another name to the subject ("یا", "veya"): a connector and the word after it, right after the subject, are the subject's. */
  alsoNamed?: RegExp;
}

/**
 * Without Hebrew points and cantillation or Arabic vowel marks, and with Arabic letter variants folded, for
 * finding the subject and the copula. Only those marks go: Japanese voicing marks are letters' own ("で" is
 * not "て"), so nothing is decomposed.
 */
function fold(text: string): string {
  return foldLetters(unmarked(text));
}

/** Without Hebrew points, Arabic vowel marks, the Arabic tatweel and bidirectional controls: removals only. */
function unmarked(text: string): string {
  return text.replace(/[֑-ׇؐ-ًؚ-ٰٟۖ-ۭ‌-‏؜ـ]/g, "");
}

/**
 * Arabic letter variants folded and the text lowercased, one character for one, so a position in the result is
 * the same position in the text it came from.
 */
function foldLetters(text: string): string {
  // "İ" lowercases to two characters ("i" and a combining dot), which would shift every position after it.
  return text
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/İ/g, "i")
    .toLowerCase();
}

/**
 * Chinese Wikipedia's conversion markup, resolved to its first form: "-{zh-hans:意识形态;zh-hant:意識形態}-"
 * reads "意识形态", and "-{Pluto}-", text kept from conversion, reads "Pluto".
 */
export function resolveConversionMarkup(text: string): string {
  return text.replace(/-\{([^{}]*)\}-/g, (_m, inner: string) => {
    const first = inner.split(";")[0];
    const variant = /^\s*[a-z]{2}(?:-[a-z]+)?\s*:(.*)$/i.exec(first);
    return (variant ? variant[1] : inner).trim();
  });
}

const RTL_STOP = /[.!?؟](?=\s|$)/g;
/**
 * A Latin-script stop that ends a sentence before a capital, a quotation mark, a bracket or the end, and after a
 * word also before a number ("…ülkedir. 1991'de"); a number's own stop is an ordinal, so "19. yüzyıl" runs on.
 */
const CASED_STOP = /(?<=[\p{L})"'”])[.!?](?=\s+[\p{Lu}\d"'“(]|$)|(?<!\p{L})[.!?](?=\s+[\p{Lu}"'“(]|$)/gu;
const CJK_STOP = /[。！？]/g;

/**
 * Whole words in Hebrew and Arabic: a run of letters on both sides ends the match, so "הוא" is not found
 * inside "ההואה". Arabic and Hebrew attach prefixes to words, which a copula never takes. Matched against
 * folded text, so the alternatives are folded too ("يُعد" is "يعد", "عبارة" is "عباره").
 */
const word = (alternatives: string[]) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${[...new Set(alternatives.map(fold))].sort((a, b) => b.length - a.length).join("|")})(?![\\p{L}\\p{N}])`,
    "u",
  );

const READERS: Record<OpeningLanguage, Reader> = {
  he: {
    stop: RTL_STOP,
    copula: word([
      "הוא",
      "היא",
      "הם",
      "הן",
      "הינו",
      "הינה",
      "הינם",
      "הינן",
      "הנו",
      "הנה",
      "היה",
      "הייתה",
      "היו",
      "מתייחס ל",
      "מתייחסת ל",
      "מתאר",
      "מתארת",
      "פירושו",
      "פירושה",
    ]),
    spaced: true,
    minLine: 30,
  },
  ar: {
    stop: RTL_STOP,
    copula: [
      word([
        "هو",
        "هي",
        "هم",
        "هن",
        "هما",
        "كان",
        "كانت",
        "يعد",
        "تعد",
        "يُعد",
        "تُعد",
        "يعتبر",
        "تعتبر",
        "يُعتبر",
        "تُعتبر",
        "يشير إلى",
        "تشير إلى",
        "عبارة عن",
        "يُعرف بأنه",
        "تُعرف بأنها",
        "يعرف بأنه",
        "تعرف بأنها",
      ]),
      // "وهو"/"وهي" (and it is) close after the subject ("بلوتو، كما يعرف باسم أفلوطون، وهو كوكب قزم…"); further on
      // they add a second predicate to a sentence that already gave one ("…مملكة إفريقية داخلية…، وهي مستقلة").
      { re: word(["وهو", "وهي"]), within: 10 },
    ],
    earliest: true,
    spaced: true,
    minLine: 30,
    subordinate: word(["أن", "بأن", "لأن", "التي", "الذي", "الذين", "حيث", "عندما", "إذا"]),
    nominal: true,
  },
  zh: {
    stop: CJK_STOP,
    copula: [/是/u, /係/u, /(?<![又称稱译譯简簡作成])为|(?<![又称稱译譯简簡作成])為/u, /(?<![意])指(?!出)/u],
    spaced: false,
    minLine: 12,
  },
  fa: {
    stop: RTL_STOP,
    // The first copula standing as a word, which a relative clause can follow ("… یهودی است که در اواخر …").
    copula: word([
      "است",
      "بود",
      "هست",
      "هستند",
      "بودند",
      "می‌باشد",
      "میباشد",
      "می باشد",
      "می‌باشند",
      "شمرده می‌شود",
      "نامیده می‌شود",
    ]),
    spaced: true,
    minLine: 30,
    verbFinal: true,
    alsoNamed: /^یا$/u,
  },
  tr: {
    stop: CASED_STOP,
    // The copular suffix on the sentence's last word ("hareketidir", "felsefedir"), not a verb's ending that looks
    // like it ("gelmektedir", "kurulmuştur", "olacaktır"), or a naming verb.
    copula:
      /(?:(?<=\p{L})(?<!mekte|makta|mış|miş|muş|müş|acak|ecek|yor)(?:d|t)(?:ır|ir|ur|ür)|\s+(?:olarak (?:tanımlanır|bilinir|adlandırılır|tanımlanmaktadır)|denir|denilir))(?=[.!]?\s*$)/u,
    spaced: true,
    minLine: 30,
    verbFinal: true,
    alsoNamed: /^(?:veya|ya da|yahut)$/u,
  },
  ja: {
    stop: CJK_STOP,
    // "は" in "または" (or), "には" and "では" is not the topic marker.
    copula: /とは|(?<![まにでた])は/u,
    spaced: false,
    minLine: 12,
    tail: /(?:のことである|のことを指す|のこと|である|であった|です|だ|を指す|をいう|という|とされる)$/u,
  },
};

/** Every edition openingDefinition reads. */
export const OPENING_LANGUAGES: readonly OpeningLanguage[] = ["he", "ar", "zh", "fa", "tr", "ja"];

/** Whether openingDefinition reads `lang`. */
export function hasOpeningReader(lang: string): lang is OpeningLanguage {
  return Object.hasOwn(READERS, lang);
}

/** Whether `lang` is written without spaces between words, so its heads compare by character pairs. */
export function unspacedLanguage(lang: string): boolean {
  return hasOpeningReader(lang) && !READERS[lang].spaced;
}

/** Bracketed asides, nested ones with them, in both Latin and full-width brackets: etymologies, pronunciations and translations. */
function withoutParentheticals(text: string): string {
  let out = "";
  let depth = 0;
  for (const c of text) {
    if (c === "(" || c === "（") depth++;
    else if ((c === ")" || c === "）") && depth > 0) depth--;
    else if (depth === 0) out += c;
  }
  // After the first replace every space is a single " ", so the second needs no "\s+".
  return out
    .replace(/\s+/g, " ")
    .replace(/ ([,،、，])/gu, "$1")
    .trim();
}

/** How far into the sentence the subject may start: within its first three words, or twelve characters ("倫理学における功利主義とは"). */
const SUBJECT_WORDS = 3;
const SUBJECT_CHARS = 12;

/**
 * Where the subject ends in the folded sentence, or -1 when the sentence doesn't open with it. In Hebrew,
 * Arabic, Persian and Turkish the subject is any word of three letters or more from the title, found inside a
 * word so a prefix ("ה", "ال", "و") doesn't hide it, and the earliest wins; it has to fall within the first three
 * words. In Chinese and Japanese it is the whole title within the first twelve characters, or the sentence's
 * opening term when that spells the title another way: Chinese Wikipedia titles one script and writes the other
 * ("无政府主义" over "無政府主義…"), so an opening term of the same length sharing two in five of its characters
 * in place, or one that starts the title or that the title starts (four characters or more), is taken for it.
 */
function subjectEnd(folded: string, title: string, r: Reader): number {
  const bare = fold(withoutParentheticals(title.replace(/_/g, " ")));
  if (r.spaced) {
    const words = [...new Set([...bare.matchAll(/[\p{L}\p{N}]+/gu)].map(([w]) => w).filter((w) => w.length >= 3))];
    const hits = words.flatMap((w) => {
      const i = folded.indexOf(w);
      return i < 0 ? [] : [{ i, end: i + w.length }];
    });
    if (!hits.length) return -1;
    const first = hits.reduce((a, b) => (b.i < a.i ? b : a));
    // Counted to the start of the word the subject sits in, so a prefix doesn't count as a word before it.
    const wordStart = folded.slice(0, first.i).search(/[\p{L}\p{N}]*$/u);
    const wordsBefore = (folded.slice(0, wordStart).match(/[\p{L}\p{N}]+/gu) ?? []).length;
    if (wordsBefore >= SUBJECT_WORDS) return -1;
    // To the end of the word the subject sits in.
    const tail = /^[\p{L}\p{N}]*/u.exec(folded.slice(first.end))?.[0] ?? "";
    return first.end + tail.length;
  }
  const t = bare.replace(/[^\p{L}\p{N}]/gu, "");
  if (!t) return -1;
  const at = folded.indexOf(t);
  if (at >= 0 && at <= SUBJECT_CHARS) return at + t.length;
  const opening = /^[\p{L}\p{N}]+/u.exec(folded)?.[0] ?? "";
  const term = opening.split(/とは|(?<![まにでた])は|是/u)[0];
  if (term.length >= 4 && (t.startsWith(term) || term.startsWith(t))) return Math.min(term.length, t.length);
  if (term.length === t.length && [...t].filter((c, i) => term[i] === c).length * 5 >= t.length * 2) {
    return term.length;
  }
  return -1;
}

/** The first sentence of a line, ending at a stop outside brackets. */
function firstSentence(line: string, r: Reader): string {
  // Sticky, so each check looks at position i only and the scan stays linear in the line's length.
  const stop = new RegExp(r.stop.source, `${r.stop.flags.replace("g", "")}y`);
  let depth = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if ("(（[「『".includes(c)) depth++;
    else if (")）]」』".includes(c) && depth > 0) depth--;
    if (depth > 0) continue;
    stop.lastIndex = i;
    if (stop.test(line)) return line.slice(0, i + 1).trim();
  }
  return line.trim();
}

/** The lead's first prose line: not list, indent or table markup, not a file's caption, long enough to be prose. */
function firstProseLine(wikitext: string, r: Reader): string | null {
  for (const raw of stripLead(wikitext).split("\n")) {
    const line = resolveConversionMarkup(raw).replace(/\s+/g, " ").trim();
    if (line.length < r.minLine || /^[:*#;|!{]/.test(line)) continue;
    // A file's caption that stripLead left: "ממוזער|280px|…", "thumb|…".
    if (/^[^|]{0,40}\|/.test(line)) continue;
    return line;
  }
  return null;
}

/** How many words a head keeps in an edition written with spaces. */
const HEAD_WORDS = 12;
/** Characters a Chinese or Japanese head keeps: about as much as twelve English words carry. */
export const OPENING_HEAD_CHARACTERS = 24;

/** The defining phrase after the copula, or before it where the copula comes last. */
function headOf(after: string, r: Reader): string | null {
  if (r.spaced) {
    const all = after
      .split(/\s+/)
      .map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}'’"״׳-]+/gu, ""))
      .filter(Boolean);
    const words = r.verbFinal ? all.slice(-HEAD_WORDS) : all.slice(0, HEAD_WORDS);
    return words.length ? words.join(" ") : null;
  }
  let letters = after.replace(/[^\p{L}\p{N}]/gu, "");
  if (r.tail) letters = letters.replace(r.tail, "");
  letters = letters.slice(0, OPENING_HEAD_CHARACTERS);
  return letters.length >= 2 ? letters : null;
}

/**
 * A sentence and its head when it defines the subject: the subject is named before the first copula or topic
 * marker, and something follows it. `title` names the subject; without one any sentence with a copula counts.
 * The sentence comes back without brackets a removed template left empty ("无政府主义（）"), cut at 400
 * characters. Null for an edition not in OPENING_LANGUAGES.
 */
export function readOpeningSentence(
  sentence: string,
  options: { lang: string; title?: string },
): OpeningDefinition | null {
  const { lang, title } = options;
  if (!hasOpeningReader(lang)) return null;
  const r = READERS[lang];
  // Found in the folded text, read from the unmarked one: the two line up character for character, so the head
  // keeps the article's own letters ("حركة", not "حركه") without its vowel marks.
  const plain = unmarked(withoutParentheticals(sentence));
  const folded = foldLetters(plain);
  const from = title === undefined ? 0 : subjectEnd(folded, title, r);
  if (from < 0) return null;
  const rest = folded.slice(from);
  const restPlain = plain.slice(from);
  let verb: RegExpExecArray | null = null;
  for (const c of Array.isArray(r.copula) ? r.copula : [r.copula]) {
    const m = (c instanceof RegExp ? c : c.re).exec(rest);
    if (!m) continue;
    if (!(c instanceof RegExp) && (rest.slice(0, m.index).match(/[\p{L}\p{N}]+/gu) ?? []).length > c.within) continue;
    if (!verb || m.index < verb.index) verb = m;
    if (!r.earliest) break;
  }
  // A copula inside a clause that a subordinating word opens ("…تنص على أن أفضل سلوك هو…") is the clause's.
  if (verb && r.subordinate?.test(rest.slice(0, verb.index))) verb = null;
  let head: string | null = null;
  if (verb && r.verbFinal) head = headOf(alsoNamedDropped(restPlain.slice(0, verb.index), r), r);
  else if (verb) head = headOf(restPlain.slice(verb.index + verb[0].length), r);
  else if (r.nominal && title !== undefined) head = headOf(nominalPredicate(restPlain), r);
  return head ? { sentence: withoutEmptyParentheses(sentence).slice(0, 400), head } : null;
}

/** Without empty parentheses and the space before them, in time linear in the text ("\s*(…)" is not). */
function withoutEmptyParentheses(text: string): string {
  let out = "";
  let from = 0;
  for (const m of text.matchAll(/（\s*）|\(\s*\)/gu)) {
    out += text.slice(from, m.index).trimEnd();
    from = m.index + m[0].length;
  }
  return out + text.slice(from);
}

/** Before a verb-final copula: without leading punctuation, or another name for the subject after "or" ("آنارشیسم یا دولت‌ستیزی …"). */
function alsoNamedDropped(text: string, r: Reader): string {
  const words = text
    .replace(/^[\s,،:]+/u, "")
    .split(/\s+/)
    .filter(Boolean);
  if (!r.alsoNamed) return words.join(" ");
  let i = 0;
  while (i < words.length) {
    if (r.alsoNamed.test(words[i])) i += 2;
    else if (r.alsoNamed.test(`${words[i]} ${words[i + 1] ?? ""}`)) i += 3;
    else break;
  }
  return words
    .slice(i)
    .join(" ")
    .replace(/^[,،]\s*/u, "");
}

/**
 * In an Arabic nominal sentence, what follows the subject phrase: the definite words that continue the subject
 * ("الإعاقة الذهنية"), and alternative names after "أو" (or) or a comma, are skipped up to the first word that
 * is neither, where the predicate begins ("…أو مذهب المنفعة نظرية أخلاقية…" gives "نظرية أخلاقية…").
 */
function nominalPredicate(rest: string): string {
  const words = rest.replace(/[،,]/g, " ، ").split(/\s+/).filter(Boolean);
  let i = 0;
  while (i < words.length) {
    const w = words[i];
    if (w === "،" || w.startsWith("ال") || w.startsWith("ٱل")) i++;
    else if (w === "او" || w === "أو" || w === "و") i += 2;
    else break;
  }
  return words.slice(i).join(" ");
}

/**
 * File namespaces stripLead doesn't know, by edition. It removes "File:", "Image:", German, French, Spanish and
 * Japanese ones; an embedded file under another name leaves its caption in the prose ("miniatuur|De econoom
 * Friedrich Hayek…", "تصغير|200بك|يسار"), which can be taken for the opening line.
 */
const FILE_NAMESPACES = [
  "Bestand", // Dutch
  "Afbeelding",
  "קובץ", // Hebrew
  "תמונה",
  "ملف", // Arabic
  "صورة",
  "文件", // Chinese
  "檔案",
  "档案",
  "图像",
  "圖像",
  "Plik", // Polish
  "Grafika",
  "Файл", // Russian, Ukrainian
  "Изображение",
  "Зображення",
  "Ficheiro", // Portuguese
  "Arquivo",
  "Imagem",
  "Immagine", // Italian
  "Dosya", // Turkish
  "Resim",
  "پرونده", // Persian
  "تصویر",
];
const FILE_LINK = new RegExp(`\\[\\[\\s*(?:${FILE_NAMESPACES.join("|")})\\s*:`, "giu");

/**
 * The wikitext with every embedded file under one of those namespaces removed, captions and the links inside them
 * included. Run it on another edition's wikitext before definitionalSentence or openingDefinition.
 */
export function withoutFileEmbeds(wikitext: string): string {
  let out = "";
  let at = 0;
  FILE_LINK.lastIndex = 0;
  for (let m = FILE_LINK.exec(wikitext); m; m = FILE_LINK.exec(wikitext)) {
    if (m.index < at) continue;
    let depth = 0;
    let end = m.index;
    for (; end < wikitext.length - 1; end++) {
      if (wikitext.startsWith("[[", end)) {
        depth++;
        end++;
      } else if (wikitext.startsWith("]]", end)) {
        depth--;
        end++;
        if (depth === 0) break;
      }
    }
    out += wikitext.slice(at, m.index);
    at = end + 1;
    FILE_LINK.lastIndex = at;
  }
  return out + wikitext.slice(at);
}

/**
 * The lead's opening sentence and its defining phrase, when the opening defines the subject, in an edition of
 * OPENING_LANGUAGES: the lead's first prose line (conversion markup resolved), its first sentence, read by
 * readOpeningSentence with `title` as the subject. Unlike definitionalSentence, only the first sentence is read.
 * Null for any other edition.
 */
export function openingDefinition(
  wikitext: string,
  title: string,
  options: { lang: string },
): OpeningDefinition | null {
  const { lang } = options;
  if (!hasOpeningReader(lang)) return null;
  const line = firstProseLine(wikitext, READERS[lang]);
  if (!line) return null;
  return readOpeningSentence(firstSentence(line, READERS[lang]), { lang, title });
}

/** Character pairs: what a Chinese or Japanese phrase is compared by, where words aren't marked. */
function pairs(text: string): Set<string> {
  const letters = text.replace(/[^\p{L}\p{N}]/gu, "");
  const out = new Set<string>();
  for (let i = 0; i + 1 < letters.length; i++) out.add(letters.slice(i, i + 2));
  if (letters.length === 1) out.add(letters);
  return out;
}

/**
 * Whether two phrases written without spaces are the same wording: each shares at least `threshold` (default
 * 0.8) of its character pairs with the other, the rule sameWording applies to words. Phrases with no letters or
 * digits match only when they are the same text.
 */
export function sameCharacterPairs(a: string, b: string, options: { threshold?: number } = {}): boolean {
  const threshold = options.threshold ?? 0.8;
  const pa = pairs(a);
  const pb = pairs(b);
  if (!pa.size || !pb.size) return a === b;
  let shared = 0;
  for (const p of pa) if (pb.has(p)) shared++;
  return shared / pa.size >= threshold && shared / pb.size >= threshold;
}
