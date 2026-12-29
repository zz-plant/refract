import {
  citationDomain,
  citationUrl,
  matchRefTags,
  matchSelfClosingRefs,
  matchTemplatesOutsideRefs,
  SHORT_FOOTNOTE_TEMPLATES,
} from "./citation-tracker.js";
import { removeComments, stripWikitext, stripWikitextWithSections } from "./wikitext-parser.js";

/** Where a source's label came from. */
export type CitedSourceKind = "domain" | "title" | "publisher" | "work" | "author-year" | "unnamed";

/** One source a citation names. */
export interface CitedSource {
  /** The link's domain, else the title, publisher or work, else "Smith 2001"; "unnamed" when it gives none of these. */
  label: string;
  kind: CitedSourceKind;
}

export interface SentenceCitations {
  /** Citations on the sentence. A reference used twice counts twice, as in `countCitations`. */
  count: number;
  /** Their sources, in order. One citation can name several: `{{sfnm}}` does. */
  sources: CitedSource[];
}

const UNNAMED: CitedSource = { label: "unnamed", kind: "unnamed" };

// Stand in for each citation while the page is stripped to prose, as in extractCitationAnchors.
const MARK_OPEN = "\u0001";
const MARK_CLOSE = "\u0002";
const MARK_OR_WORD = new RegExp(`${MARK_OPEN}(\\d+)${MARK_CLOSE}|[\\p{L}\\p{N}]+`, "gu");
const WORD = /[\p{L}\p{N}]+/gu;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

const NAMED_REFERENCES = new Set(["r"]);

/** The template parts of a text: for each template, nested ones included, where each of its `|`-separated parts lies. */
interface TemplatePart {
  /** Where the template opens. */
  template: number;
  start: number;
  end: number;
}

/** Every part of every template, in one pass. A `|` inside a link belongs to the link. */
function templateParts(text: string): TemplatePart[] {
  const parts: TemplatePart[] = [];
  const open: Array<{ link: boolean; at: number; from: number }> = [];
  for (let i = 0; i < text.length; i++) {
    const top = open.at(-1);
    const two = text.slice(i, i + 2);
    if (two === "{{" || two === "[[") {
      open.push({ link: two === "[[", at: i, from: i + 2 });
      i++;
    } else if (two === "]]" && top?.link) {
      open.pop();
      i++;
    } else if (two === "}}") {
      // A link left open inside the template ends with it.
      while (open.at(-1)?.link) open.pop();
      const template = open.pop();
      if (template) parts.push({ template: template.at, start: template.from, end: i });
      i++;
    } else if (text[i] === "|" && top && !top.link) {
      parts.push({ template: top.at, start: top.from, end: i });
      top.from = i + 1;
    }
  }
  return parts.sort((a, b) => a.template - b.template || a.start - b.start);
}

const PARAMETER_NAME = /^\s*([\p{L}\p{N}_-]+)\s*=/u;

/** A parameter's name, lowercased, and where its value starts. Names are short, so only the start is looked at. */
function parameter(text: string, part: TemplatePart): { name: string; from: number } | null {
  const match = PARAMETER_NAME.exec(text.slice(part.start, Math.min(part.end, part.start + 80)));
  return match ? { name: match[1].toLowerCase(), from: part.start + match[0].length } : null;
}

/** `{{lang|fr|Pluton}}`, which stands for its last part. */
const LANG_TEMPLATE = /\{\{\s*lang\s*\|[^{}|]*\|([^{}|]*)\}\}/gi;
const plain = (wikitext: string) => stripWikitext(wikitext.replace(LANG_TEMPLATE, "$1")).replace(/\s+/g, " ").trim();

const YEAR = /^(?:c\.\s*)?\d{3,4}[a-z]?$|^n\.?\s?d\.?$/i;

function authorYear(authors: readonly string[], year: string | undefined): CitedSource {
  if (authors.length === 0) return UNNAMED;
  const who = authors.length > 2 ? `${authors[0]} et al.` : authors.join(" & ");
  return { label: year ? `${who} ${year}` : who, kind: "author-year" };
}

/** The works a shortened footnote points to: one, or several for `{{sfnm|1a1=Smith|1y=2001|2a1=Jones|2y=2004}}`. */
function footnoteSources(raw: string): CitedSource[] {
  const named = new Map<string, string>();
  const positional: string[] = [];
  for (const part of templateParts(raw).filter((p) => p.template === 0 && p.start > 2)) {
    const param = parameter(raw, part);
    const value = plain(raw.slice(param?.from ?? part.start, part.end));
    if (!value) continue;
    if (param) named.set(param.name, value);
    else positional.push(value);
  }
  const listed = (name: (n: number) => string) =>
    [1, 2, 3, 4].map((n) => named.get(name(n))).filter((value) => value !== undefined);
  if (/^\{\{\s*sfnmp?\s*\|/i.test(raw)) {
    const works: CitedSource[] = [];
    for (let n = 1; named.has(`${n}a1`) || named.has(`${n}y`); n++) {
      works.push(
        authorYear(
          listed((a) => `${n}a${a}`),
          named.get(`${n}y`),
        ),
      );
    }
    return works.length ? works : [UNNAMED];
  }
  const last = positional.at(-1);
  const year = positional.length > 1 && last && YEAR.test(last) ? positional.pop() : named.get("year");
  const authors = named.has("last") || named.has("last1") ? listed((n) => `last${n}`) : positional;
  if (named.has("last") && !named.has("last1")) authors.unshift(named.get("last") as string);
  return [authorYear(authors, year)];
}

const ARCHIVE_DOMAINS = new Set([
  "web.archive.org",
  "archive.org",
  "webarchive.org.uk",
  "archive.today",
  "archive.ph",
  "archive.is",
]);
/** What follows the copy's date in an archive link: "/web/20200101000000/https://example.org/". */
const ARCHIVED = /\/\d{4,14}(?:[a-z]{2}_)?\/([^\s]+)$/i;

/** The domain a link names; for an archived copy, the original site's. */
function sourceDomain(url: string): string | undefined {
  const absolute = (link: string) => (/^https?:/i.test(link) ? link : `http://${link.replace(/^\/\//, "")}`);
  const domain = citationDomain(absolute(url));
  if (!domain || !ARCHIVE_DOMAINS.has(domain)) return domain;
  const original = ARCHIVED.exec(url)?.[1];
  return (original && citationDomain(absolute(original))) || domain;
}

/** The parameters that name a source without a link, in the order they are looked for. */
const NAMING: ReadonlyArray<{ kind: CitedSourceKind; names: ReadonlySet<string> }> = [
  { kind: "title", names: new Set(["title"]) },
  { kind: "publisher", names: new Set(["publisher"]) },
  {
    kind: "work",
    names: new Set(["work", "website", "newspaper", "journal", "magazine", "periodical", "encyclopedia", "dictionary"]),
  },
];

/** The sources a reference's text names. */
function referenceSources(content: string): CitedSource[] {
  const url = citationUrl(content);
  const domain = url && sourceDomain(url);
  if (domain) return [{ label: domain, kind: "domain" }];
  const params = templateParts(content).flatMap((part) => {
    const param = parameter(content, part);
    return param ? [{ ...param, end: part.end }] : [];
  });
  for (const { kind, names } of NAMING) {
    for (const { name, from, end } of params) {
      const label = names.has(name) ? plain(content.slice(from, end)) : "";
      if (label) return [{ label, kind }];
    }
  }
  const footnotes = matchTemplatesOutsideRefs(content, [], SHORT_FOOTNOTE_TEMPLATES);
  return footnotes.length ? footnotes.flatMap((f) => footnoteSources(f.raw)) : [UNNAMED];
}

const isNote = (attrs: string) => /\bgroup\s*=/i.test(attrs);

function referenceName(attrs: string): string | undefined {
  const match = /\bname\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(attrs);
  return (match?.[1] ?? match?.[2] ?? match?.[3])?.trim() || undefined;
}

/**
 * The citations attached to one sentence, and what each one cites.
 *
 * A citation is attached when it stands inside the sentence or straight after
 * it, before the next word or line. `<ref>` tags, `{{r}}`, and the sfn and
 * harv templates count, as they do for `countCitations`. Notes
 * (`<ref group=…>`), references commented out and references inside another
 * template, such as an infobox, don't.
 *
 * `sentence` is plain text, as `definitionalSentence` or `stripLead` gives it.
 * It is found by its words, so differences in punctuation, spacing and case
 * don't matter, and the first place that has them all in order is read. Null
 * when the text doesn't have the sentence.
 *
 * A reused reference takes the label of its definition, which can be anywhere
 * in `wikitext`: given the lead alone, one defined further down is `unnamed`.
 * So is a citation written out as plain text. An archived copy's link is
 * labelled with the original site.
 *
 * To say which sources an edit added or removed, compare the results for the
 * revision before it and the one it made.
 */
export function sentenceCitations(wikitext: string, sentence: string): SentenceCitations | null {
  const text = removeComments(wikitext, "").replaceAll(MARK_OPEN, "").replaceAll(MARK_CLOSE, "");
  const refs = matchRefTags(text);

  const definitions = new Map<string, string>();
  for (const { attrs, content } of refs) {
    const name = referenceName(attrs);
    if (name && content.trim() && !isNote(attrs) && !definitions.has(name)) definitions.set(name, content);
  }
  const reused = (name: string | undefined) => {
    const content = name && definitions.get(name);
    return content ? referenceSources(content) : [UNNAMED];
  };

  /** Every citation in the text, with a function that reads its sources, so only the sentence's own are read. */
  const spans: Array<{ start: number; end: number; citations: Array<() => CitedSource[]> }> = [];
  for (const { attrs, content, start, end } of refs) {
    const read = () => (content.trim() ? referenceSources(content) : reused(referenceName(attrs)));
    spans.push({ start, end, citations: isNote(attrs) ? [] : [read] });
  }
  for (const { attrs, start, end } of matchSelfClosingRefs(text)) {
    spans.push({ start, end, citations: isNote(attrs) ? [] : [() => reused(referenceName(attrs))] });
  }
  for (const { raw, start, end } of matchTemplatesOutsideRefs(text, refs, SHORT_FOOTNOTE_TEMPLATES)) {
    spans.push({ start, end, citations: [() => footnoteSources(raw)] });
  }
  for (const { raw, start, end } of matchTemplatesOutsideRefs(text, refs, NAMED_REFERENCES)) {
    const parts = templateParts(raw).filter((p) => p.template === 0 && p.start > 2);
    const params = parts.map((part) => parameter(raw, part));
    const note = params.some((param) => param?.name === "group" || param?.name === "g");
    const names = parts.filter((_, i) => !params[i]).map((part) => raw.slice(part.start, part.end).trim());
    spans.push({ start, end, citations: note ? [] : names.filter(Boolean).map((name) => () => reused(name)) });
  }
  spans.sort((a, b) => a.start - b.start);

  let marked = "";
  let at = 0;
  const marks: Array<Array<() => CitedSource[]>> = [];
  for (const { start, end, citations } of spans) {
    if (start < at) continue;
    marked += `${text.slice(at, start)}${MARK_OPEN}${marks.length}${MARK_CLOSE}`;
    marks.push(citations);
    at = end;
  }
  const prose = stripWikitextWithSections(marked + text.slice(at)).text;

  // The page's words and the sentence's, each with a space on both sides, so a match starts and ends at whole words.
  const wanted = ` ${(sentence.match(WORD) ?? []).map((word) => word.toLowerCase()).join(" ")} `;
  if (!wanted.trim()) return null;
  const words: Array<{ offset: number; start: number; end: number }> = [];
  const placed: Array<{ start: number; citations: Array<() => CitedSource[]> }> = [];
  const pieces: string[] = [];
  let offset = 1;
  for (const match of prose.matchAll(MARK_OR_WORD)) {
    const start = match.index ?? 0;
    if (match[1] !== undefined) {
      placed.push({ start, citations: marks[Number(match[1])] });
      continue;
    }
    const word = match[0].toLowerCase();
    words.push({ offset, start, end: start + match[0].length });
    pieces.push(word);
    offset += word.length + 1;
  }
  const found = ` ${pieces.join(" ")} `.indexOf(wanted);
  if (found < 0) return null;
  const first = words.find((w) => w.offset === found + 1);
  const last = words.filter((w) => w.offset > found && w.offset < found + wanted.length - 1).at(-1);
  if (!first || !last) return null;

  // Past the last word: closing punctuation, spaces and the citations after the full stop.
  let stop = last.end;
  while (stop < prose.length && prose[stop] !== "\n") {
    if (prose[stop] === MARK_OPEN) stop = prose.indexOf(MARK_CLOSE, stop);
    else if (LETTER_OR_DIGIT.test(String.fromCodePoint(prose.codePointAt(stop) as number))) break;
    stop++;
  }
  const attached = placed.filter((p) => p.start > first.start && p.start < stop).flatMap((p) => p.citations);
  return { count: attached.length, sources: attached.flatMap((read) => read()) };
}
