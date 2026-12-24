/**
 * Writes the data behind the docs site's "This week's changes" page: what changed in the last week on
 * the ten benchmark pages, read from Wikipedia when the site is built. docs-deploy.yml runs it daily.
 *
 *   bun scripts/weekly-changes.ts [output.json]     (needs `bun run build` first)
 *
 * The page republishes other people's text, some of it about living people, and an edit can be vandalism
 * that is undone or hidden soon after. So:
 *
 * - The week ends a day before the run, and a version of the page that was undone soon after is never
 *   one of the two compared (findRevertedStates).
 * - New wording is quoted only while it is still on the page.
 * - Old wording is quoted only when it had been up for a day before the week began, and never on a page
 *   about a living person.
 * - Sentences taken out are counted, not quoted.
 * - A version whose text an administrator has hidden is never compared or quoted.
 * - Nothing read here is committed. Each run starts over and replaces the last one's page, so text hidden
 *   or removed since is gone from the site at the next run.
 *
 * No editor's name is written, and the log names pages and counts, never page text.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  citationTracker,
  extractCategories,
  pairRewordings,
  sanitizeWikitext,
  splitSentences,
  stripWikitextSections,
  wordDiff,
} from "@refract-org/analyzers";
import type { Revision, SourceAttribution } from "@refract-org/evidence-graph";
import {
  findRevertedStates,
  MediaWikiClient,
  type RevisionMetadata,
  setDefaultMaxlag,
  sourceAttribution,
} from "@refract-org/ingestion";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Days compared. A day alone is usually empty: over three months GPT-4 changed on five of them. */
export const WINDOW_DAYS = 7;
/** Hours new wording has to have been up before it is quoted, and old wording before the week began. */
export const SETTLE_HOURS = 24;
/** Most sentences quoted for one page, reworded and new together. The rest are counted. */
export const MAX_QUOTES = 5;
/** Longest quote, and longest stretch of unchanged words shown whole in a rewording. */
const MAX_QUOTE_LENGTH = 400;
const MAX_UNCHANGED = 160;

export interface QuotePart {
  op: "same" | "del" | "add";
  text: string;
}
export interface PageChanges {
  title: string;
  url: string;
  historyUrl: string;
  status: "read" | "unread";
  /** Wikipedia's own comparison of the two versions. */
  compareUrl?: string;
  livingPerson?: boolean;
  /** Edits made during the week, how many were soon undone, and how many have a part hidden. */
  edits?: number;
  undone?: number;
  hidden?: number;
  reworded?: Array<{ section: string; parts: QuotePart[]; oldWordingShown: boolean }>;
  added?: Array<{ section: string; text: string }>;
  /** Reworded or new sentences past MAX_QUOTES. */
  notQuoted?: number;
  removed?: number;
  sources?: { added: number; removed: number; addedDomains: string[] };
}
export interface WeeklyChanges {
  builtAt: string;
  from: string;
  to: string;
  license: { name: string; url: string };
  pages: PageChanges[];
}

// ── Prose ──

/** Stands where a template's output was: quoted as […], so a quote never closes up over a missing number. */
const GAP = "\uFFFC";

/** Inline templates a reader sees nothing of, or a footnote mark at most. */
const INVISIBLE =
  /^(?:efn|refn|sfn|sfnp|sfnm|r|rp|cn|fact|citation needed|clarify|when|who|by whom|which|dubious|update inline|needs update|better source needed|better source|verify source|failed verification|page needed|full citation needed|unreliable source\??|anchor|use [a-z ]+|short description|pp-[a-z-]+|toc [a-z ]+|clear|-)$/;

/** Each outermost template replaced by the text it shows when that is one of its arguments, by nothing, or by GAP. */
export function markTemplates(wikitext: string): string {
  let out = "";
  let from = 0;
  let depth = 0;
  let open = 0;
  for (let i = 0; i < wikitext.length - 1; i++) {
    const two = wikitext.slice(i, i + 2);
    if (two === "{{") {
      if (depth++ === 0) open = i;
      i++;
    } else if (two === "}}" && depth > 0) {
      i++;
      if (--depth > 0) continue;
      const [name = "", ...args] = wikitext.slice(open + 2, i - 1).split("|");
      const key = name.replaceAll("_", " ").trim().toLowerCase();
      const plain = args.every((arg) => !/[{}[\]=]/.test(arg));
      let shown = GAP;
      if (INVISIBLE.test(key)) shown = "";
      else if (key === "snd" || key === "spnd") shown = " – ";
      else if (key === "nowrap" && plain && args.length === 1) shown = args[0];
      else if (key === "lang" && plain && args.length === 2) shown = args[1];
      out += wikitext.slice(from, open) + shown;
      from = i + 1;
    }
  }
  // An opener that never closes leaves everything after it as written; the prose filter drops it.
  return out + wikitext.slice(from);
}

const ENTITIES: Record<string, string> = {
  nbsp: " ",
  thinsp: " ",
  ndash: "–",
  mdash: "—",
  minus: "−",
  amp: "&",
  quot: '"',
  lt: "<",
  gt: ">",
  deg: "°",
  times: "×",
};
function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d{1,7});/g, (all, code) => (Number(code) <= 0x10ffff ? String.fromCodePoint(Number(code)) : all))
    .replace(/&([a-z]+);/gi, (all, name) => ENTITIES[name.toLowerCase()] ?? all);
}

const BACK_MATTER =
  /^(?:see also|references|notes|footnotes|citations|sources|bibliography|works cited|further reading|external links)$/i;
/** Lists, table rows, indented blocks and anything with markup left in it are not sentences. */
const NOT_PROSE = /^[*#:;|!{}=]|[|{}<>]|\[\[|\]\]|__[A-Z]+__/;
const WHOLE_SENTENCE = /^["'“‘([]?[\p{Lu}\p{N}\uFFFC].*[.!?]["'”’)\]]*$/u;

export interface Sentence {
  text: string;
  section: string;
  /** Words and numbers alone, lowercased: two sentences with one key differ in punctuation or case at most. */
  key: string;
}

/** The whole sentences of a page's prose, in page order, without its lists, tables and reference sections. */
export function sentencesOf(wikitext: string): Sentence[] {
  const out: Sentence[] = [];
  for (const { section, text } of stripWikitextSections(markTemplates(wikitext))) {
    const title = decodeEntities(sanitizeWikitext(section.replaceAll(GAP, ""))).trim();
    if (BACK_MATTER.test(title)) continue;
    for (const line of text.split(/\n+/)) {
      const prose = decodeEntities(line)
        .replace(/\s+/g, " ")
        .replace(/ ([,.;:])/g, "$1")
        .trim();
      if (!prose || NOT_PROSE.test(prose)) continue;
      for (const sentence of splitSentences(prose, { minLength: 25 })) {
        if (!WHOLE_SENTENCE.test(sentence)) continue;
        const words = sentence.toLowerCase().match(/[\p{L}\p{N}]+|\uFFFC/gu) ?? [];
        out.push({
          text: sentence.replaceAll(GAP, "[…]"),
          section: title === "(lead)" ? "Introduction" : title,
          key: words.join(" "),
        });
      }
    }
  }
  return out;
}

/** `text` cut to `max` characters at a word, with "…" where the cut is. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const end = text.lastIndexOf(" ", max);
  return `${text.slice(0, end > 0 ? end : max)}…`;
}

/** Long unchanged stretches shortened to the words next to a change. */
function shortenUnchanged(parts: QuotePart[]): QuotePart[] {
  const side = MAX_UNCHANGED / 2;
  return parts.map((part, i) => {
    if (part.op !== "same") return { ...part, text: cut(part.text, MAX_QUOTE_LENGTH) };
    if (part.text.length <= MAX_UNCHANGED) return part;
    const head = i === 0 ? "" : part.text.slice(0, part.text.lastIndexOf(" ", side));
    const tail = i === parts.length - 1 ? "" : part.text.slice(part.text.indexOf(" ", part.text.length - side));
    return { op: "same", text: `${head}${head ? " " : ""}…${tail}` };
  });
}

// ── One page ──

/** The version readers saw at `moment`: the last made by then that was not soon undone and whose text is not hidden. */
export function standingAt(history: readonly RevisionMetadata[], moment: number): RevisionMetadata | undefined {
  const undone = findRevertedStates(history);
  return [...history]
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.revId - b.revId)
    .filter((r) => Date.parse(r.timestamp) <= moment && !undone.has(r.revId) && !r.hidden?.includes("text"))
    .at(-1);
}

const sourceUrls = (revision: Revision) =>
  new Set(
    citationTracker
      .extractCitations(revision.content)
      .map((citation) => citation.url)
      .filter((url): url is string => !!url),
  );
function domainOf(url: string): string | undefined {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return undefined;
  }
}

/** What changed between `start` and `end`, quoting only what the rules at the top of this file allow. */
export function compareVersions(versions: {
  /** The version up a day before the week began, */
  before: Revision;
  /** when it began, */
  start: Revision;
  /** when it ended, */
  end: Revision;
  /** and now. */
  latest: Revision;
}): Required<Pick<PageChanges, "livingPerson" | "reworded" | "added" | "notQuoted" | "removed" | "sources">> {
  const { before, start, end, latest } = versions;
  const livingPerson = [start, end, latest].some((r) => extractCategories(r.content).includes("living people"));
  const old = sentencesOf(start.content);
  const now = sentencesOf(end.content);
  const keys = (sentences: Sentence[]) => new Set(sentences.map((s) => s.key));
  const [oldKeys, nowKeys] = [keys(old), keys(now)];
  const settled = keys(sentencesOf(before.content));
  const current = keys(sentencesOf(latest.content));

  const gone = old.filter((s) => !nowKeys.has(s.key));
  const came = now.filter((s) => !oldKeys.has(s.key));
  const byText = new Map([...gone, ...came].map((s) => [s.text, s]));
  const paired = pairRewordings({ added: came.map((s) => s.text), removed: gone.map((s) => s.text) });
  const rewordedFrom = new Map(paired.reworded.map(({ from, to }) => [to, from]));

  const reworded: PageChanges["reworded"] & object = [];
  const added: PageChanges["added"] & object = [];
  let notQuoted = 0;
  // In page order, so no choice is made about which change matters more.
  for (const sentence of came) {
    if (!current.has(sentence.key)) continue;
    if (reworded.length + added.length >= MAX_QUOTES) {
      notQuoted++;
      continue;
    }
    const from = rewordedFrom.get(sentence.text);
    if (from === undefined) {
      added.push({ section: sentence.section, text: cut(sentence.text, MAX_QUOTE_LENGTH) });
      continue;
    }
    const oldWordingShown = !livingPerson && settled.has(byText.get(from)?.key ?? "");
    const parts = wordDiff(from, sentence.text).filter((part) => oldWordingShown || part.op !== "del");
    reworded.push({ section: sentence.section, parts: shortenUnchanged(parts), oldWordingShown });
  }

  const [oldUrls, nowUrls, currentUrls] = [start, end, latest].map(sourceUrls);
  const newUrls = [...nowUrls].filter((url) => !oldUrls.has(url) && currentUrls.has(url));
  const domains = new Set(newUrls.map(domainOf).filter((domain): domain is string => !!domain));
  return {
    livingPerson,
    reworded,
    added,
    notQuoted,
    removed: paired.removed.filter((text) => !current.has(byText.get(text)?.key ?? "")).length,
    sources: {
      added: newUrls.length,
      removed: [...oldUrls].filter((url) => !nowUrls.has(url) && !currentUrls.has(url)).length,
      addedDomains: [...domains].slice(0, 5),
    },
  };
}

type Links = Pick<PageChanges, "title" | "url" | "historyUrl">;
function linksOf(credit: SourceAttribution): Links {
  return { title: credit.pageTitle, url: credit.url ?? "", historyUrl: credit.historyUrl ?? "" };
}

async function readPage(client: MediaWikiClient, title: string, now: number, apiUrl?: string): Promise<PageChanges> {
  const to = now - SETTLE_HOURS * HOUR;
  const from = to - WINDOW_DAYS * DAY;
  const settledBy = from - SETTLE_HOURS * HOUR;

  const page = await client.resolveTitle(title);
  if (!page) throw new Error("the page was not found");
  // Every edit since a day before the week began, and enough earlier ones to tell whether the version
  // up at that moment was one soon undone.
  const [earlier, since] = [
    await client.fetchRevisionMetadata(page.title, { start: new Date(settledBy), direction: "older", limit: 50 }),
    await client.fetchRevisionMetadata(page.title, { start: new Date(settledBy), direction: "newer" }),
  ];
  const history = [...new Map([...earlier, ...since].map((r) => [r.revId, r])).values()].sort(
    (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.revId - b.revId,
  );
  const [before, start, end] = [settledBy, from, to].map((moment) => standingAt(history, moment));
  const latest = history.at(-1);
  if (!before || !start || !end || !latest)
    throw new Error("no usable version was found for the start or end of the week");

  const texts = new Map(
    (await client.fetchRevisionsByIds([before, start, end, latest].map((r) => r.revId))).map((r) => [r.revId, r]),
  );
  // Read again here because a version can be hidden between the two requests.
  const textOf = (revision: RevisionMetadata): Revision => {
    const found = texts.get(revision.revId);
    if (!found || found.contentAvailable === false) throw new Error("a version it needs has its text hidden");
    return found;
  };

  const undone = findRevertedStates(history);
  const week = history.filter((r) => Date.parse(r.timestamp) > from && Date.parse(r.timestamp) <= to);
  const credit = linksOf(sourceAttribution(page.title, apiUrl));
  const compare = new URL(credit.url);
  compare.search = new URLSearchParams({ oldid: String(start.revId), diff: String(end.revId) }).toString();
  return {
    ...credit,
    status: "read",
    compareUrl: compare.href,
    edits: week.length,
    undone: week.filter((r) => undone.has(r.revId)).length,
    hidden: week.filter((r) => r.hidden?.length).length,
    ...compareVersions({ before: textOf(before), start: textOf(start), end: textOf(end), latest: textOf(latest) }),
  };
}

// ── All pages ──

/**
 * The week's changes on `titles`. A page that can't be read is listed as unread, with nothing quoted,
 * and the others are still read.
 */
export async function weeklyChanges(
  titles: readonly string[],
  options: { now?: number; apiUrl?: string; log?: (line: string) => void } = {},
): Promise<WeeklyChanges> {
  const now = options.now ?? Date.now();
  const to = now - SETTLE_HOURS * HOUR;
  const client = new MediaWikiClient(options.apiUrl ? { apiUrl: options.apiUrl } : undefined);
  const pages: PageChanges[] = [];
  for (const title of titles) {
    const started = Date.now();
    try {
      const page = await readPage(client, title, now, options.apiUrl);
      pages.push(page);
      const quoted = (page.reworded?.length ?? 0) + (page.added?.length ?? 0);
      options.log?.(`${title}: ${page.edits} edits, ${quoted} sentences quoted, ${Date.now() - started} ms`);
    } catch (error) {
      pages.push({ ...linksOf(sourceAttribution(title, options.apiUrl)), status: "unread" });
      options.log?.(`::warning::${title} could not be read: ${(error as Error).message}`);
    }
  }
  const credit = sourceAttribution(titles[0] ?? "", options.apiUrl);
  return {
    builtAt: new Date(now).toISOString(),
    from: new Date(to - WINDOW_DAYS * DAY).toISOString(),
    to: new Date(to).toISOString(),
    license: { name: credit.license ?? "", url: credit.licenseUrl ?? "" },
    pages,
  };
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === self) {
  const root = resolve(dirname(self), "..");
  const output = resolve(process.argv[2] ?? `${root}/apps/docs/.data/weekly-changes.json`);
  const manifest = JSON.parse(readFileSync(`${root}/benchmarks/ground-truth/manifest.json`, "utf8")) as {
    pages: Array<{ page: string }>;
  };
  setDefaultMaxlag(5);
  const data = await weeklyChanges(
    manifest.pages.map((p) => p.page),
    { log: (line) => console.log(line) },
  );
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, `${JSON.stringify(data, null, 2)}\n`);
}
