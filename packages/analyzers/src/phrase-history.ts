/**
 * When a phrase entered and left one section of a page, over its whole
 * history. A phrase can come and go many times, so a bisection finds a change
 * but not the first; this walks forward with `locateFirstChange`, which checks
 * earlier revisions before trusting a hit.
 *
 * Pure: the caller supplies the revision list and the function that reads text.
 */
import { locateFirstChange } from "./locate-change.js";
import { exactRestorations } from "./snapshot-at.js";
import { fold } from "./talk-closes.js";
import { splitSentences } from "./text-compare.js";
import { stripWikitext } from "./wikitext-parser.js";

/** What phraseHistory needs to know of each revision. A client's revision metadata fits. */
export interface PhraseRevision {
  revId: number;
  timestamp: string;
  /** MediaWiki's digest of the revision's text; absent when the text is hidden. Reverted states are found from it. */
  sha1?: string;
}

/**
 * Reads one section's wikitext for up to 50 revisions in one request, keyed by revision ID. A revision without that
 * section has no entry. A client's `fetchSections` fits.
 */
export type SectionFetcher = (revisionIds: number[], section: number) => Promise<ReadonlyMap<number, string>>;

export interface PhraseHistoryOptions<R extends PhraseRevision = PhraseRevision> {
  /** The section to read, numbered as MediaWiki numbers them. Default 0, the lead. */
  section?: number;
  /** `anywhere` in the section (the default), or only at the `start` of its first line of prose. */
  at?: "anywhere" | "start";
  /** Calls to `fetchSections` allowed. Default 40. */
  maxRequests?: number;
  /**
   * Finds the reverted states to skip, in place of the built-in rule: exact
   * restorations by `sha1` within 48 hours. `findRevertedStates` in
   * `@refract-org/ingestion` fits, and adds damage repaired by hand.
   */
  revertedStates?: (revisions: readonly R[]) => ReadonlySet<number>;
}

/** A revision that has the phrase, and the sentence it is in. */
export interface PhraseSighting {
  revisionId: number;
  timestamp: string;
  sentence: string;
}

/** One unbroken stay of the phrase in the section. */
export interface PhraseStretch {
  /** The edit that brought the phrase in. */
  first: PhraseSighting;
  /** The last revision that has it: the latest one, while it is still there. Null when requests ran out first. */
  last: PhraseSighting | null;
  /** The edit that took it out. Null while it is still there, and when requests ran out first. */
  removedBy: { revisionId: number; timestamp: string } | null;
}

export interface PhraseHistory {
  /** The first revision with the phrase. Null when none has it, or requests ran out before it was found. */
  first: PhraseSighting | null;
  /** The last revision with the phrase. Null when none has it, or requests ran out before it was found. */
  last: PhraseSighting | null;
  /** Whether the latest revision has the phrase. */
  presentNow: boolean;
  /** Every stay found, oldest first. */
  stretches: PhraseStretch[];
  /** False when `maxRequests` ran out. The stretches listed are then the earliest ones, and later ones may be missing. */
  complete: boolean;
  /** Calls made to `fetchSections`. */
  requests: number;
  /** Revisions whose section was read. */
  revisionsRead: number;
  /** Revisions left out as reverted states or hidden text. */
  revisionsSkipped: number;
}

const BATCH = 50;
const DEFAULT_MAX_REQUESTS = 40;
const REVERT_WINDOW_HOURS = 48;

/** A page that only points to another one: its text is the target's title, not prose. */
const REDIRECT = /^\s*#\p{L}+\s*(?::\s*)?\[\[/u;
/** Indented lines, lists and table leftovers, which can come before the first line of prose. */
const NOT_PROSE = /^[:;|!{*#]/;

const withoutLeadingMarks = (text: string) => text.replace(/^[^\p{L}\p{N}]+/u, "");

/** The sentence of a section that has the phrase, or null. A phrase that runs over a sentence break gives both sentences. */
function sentenceWith(wikitext: string, phrase: string, at: "anywhere" | "start"): string | null {
  if (REDIRECT.test(wikitext)) return null;
  const lines = stripWikitext(wikitext)
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (at === "start") {
    const line = lines.find((l) => !NOT_PROSE.test(l) && /\p{L}/u.test(l));
    if (!line || !withoutLeadingMarks(fold(line)).startsWith(withoutLeadingMarks(phrase))) return null;
    return splitSentences(line)[0] ?? line;
  }
  for (const line of lines) {
    if (!fold(line).includes(phrase)) continue;
    const sentences = splitSentences(line);
    const one = sentences.find((s) => fold(s).includes(phrase));
    if (one) return one;
    for (let i = 0; i + 1 < sentences.length; i++) {
      const two = `${sentences[i]} ${sentences[i + 1]}`;
      if (fold(two).includes(phrase)) return two;
    }
    return line;
  }
  return null;
}

/** n evenly spaced indexes in [0, last]. */
const spaced = (last: number, n: number) => [
  ...new Set(Array.from({ length: n }, (_, j) => Math.round((last * j) / (n - 1)))),
];

class OutOfRequests extends Error {}

/**
 * When a phrase entered a section and when it left, each time.
 *
 * `metadata` is the page's revisions in any order. Reverted states and
 * revisions whose text is hidden are skipped. Fifty evenly spaced revisions
 * are read first; then each arrival and departure they show is traced to the
 * edit that made it, with a check of the revisions just before and after it. A
 * stay or an absence that falls wholly between revisions that were read is not
 * seen, so one that lasted a few edits can be missed.
 *
 * Matching is on the section's prose, as a reader sees it. Case, spacing, and
 * variants of hyphens and quotation marks are ignored, so "far-right" finds
 * "Far right". The phrase can match inside a longer word.
 *
 * Throws a RangeError for a phrase with no letters or digits.
 */
export async function phraseHistory<R extends PhraseRevision>(
  metadata: readonly R[],
  phrase: string,
  fetchSections: SectionFetcher,
  options: PhraseHistoryOptions<R> = {},
): Promise<PhraseHistory> {
  const { section = 0, at = "anywhere", maxRequests = DEFAULT_MAX_REQUESTS } = options;
  const wanted = fold(phrase);
  if (!/[\p{L}\p{N}]/u.test(wanted)) throw new RangeError("phrase must have a letter or a digit.");
  if (!Number.isSafeInteger(section) || section < 0) throw new RangeError("section must be a non-negative integer.");
  if (!Number.isSafeInteger(maxRequests) || maxRequests < 1)
    throw new RangeError("maxRequests must be a positive integer.");

  const sorted = [...metadata].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.revId - b.revId);
  const reverted = options.revertedStates?.(sorted) ?? exactRestorations(sorted, REVERT_WINDOW_HOURS);
  // A source that gives no digests at all says nothing about which texts are hidden.
  const digests = sorted.some((r) => r.sha1);
  const revisions = sorted.filter((r) => !reverted.has(r.revId) && (!digests || r.sha1));
  const ids = revisions.map((r) => r.revId);
  const position = new Map(ids.map((id, i) => [id, i]));

  /** For each revision read, the sentence with the phrase, or null. */
  const seen = new Map<number, string | null>();
  let requests = 0;
  const read = async (revisionIds: number[]): Promise<ReadonlyMap<number, string | null>> => {
    const missing = [...new Set(revisionIds.filter((id) => !seen.has(id)))];
    for (let i = 0; i < missing.length; i += BATCH) {
      if (requests >= maxRequests) throw new OutOfRequests();
      requests++;
      const batch = missing.slice(i, i + BATCH);
      const texts = await fetchSections(batch, section);
      for (const id of batch) {
        const text = texts.get(id);
        seen.set(id, text === undefined ? null : sentenceWith(text, wanted, at));
      }
    }
    return new Map(revisionIds.map((id) => [id, seen.get(id) ?? null]));
  };

  const has = (sentence: string | null | undefined) => typeof sentence === "string";
  /** The earliest revision at or after `from`, among those read, that has the phrase or lacks it; -1 when none does. */
  const nextRead = (from: number, present: boolean) => {
    let best = -1;
    for (const [id, sentence] of seen) {
      const i = position.get(id) as number;
      if (i >= from && has(sentence) === present && (best < 0 || i < best)) best = i;
    }
    return best;
  };
  /** The first revision in [from, to] that has the phrase or lacks it, given that `to` does. */
  const firstIn = async (from: number, to: number, present: boolean) => {
    const isNew = (sentence: string | null | undefined) => has(sentence) === present;
    const found = await locateFirstChange<string | null>(ids.slice(from, to), isNew, read, { k: BATCH, seen });
    return from + (found?.index ?? to - from);
  };
  /** Reads the revisions 1, 2, 4, 8… edits after a change: a phrase that flickers does so near one. */
  const checkAfter = (i: number) =>
    read(
      Array.from({ length: 20 }, (_, n) => i + 2 ** n)
        .filter((j) => j < ids.length)
        .map((j) => ids[j]),
    );
  const revisionAt = (i: number) => ({ revisionId: ids[i], timestamp: revisions[i].timestamp });
  const sighting = (i: number): PhraseSighting => ({ ...revisionAt(i), sentence: seen.get(ids[i]) as string });

  const latest = ids.length - 1;
  const stretches: PhraseStretch[] = [];
  let complete = true;
  if (latest >= 0) {
    try {
      await read(spaced(latest, BATCH).map((i) => ids[i]));
      let from = 0;
      for (;;) {
        const present = nextRead(from, true);
        if (present < 0) break;
        const entry = await firstIn(from, present, true);
        const stretch: PhraseStretch = { first: sighting(entry), last: null, removedBy: null };
        stretches.push(stretch);
        await checkAfter(entry);
        const absent = nextRead(entry + 1, false);
        if (absent < 0) {
          stretch.last = sighting(latest);
          break;
        }
        const exit = await firstIn(entry + 1, absent, false);
        stretch.last = sighting(exit - 1);
        stretch.removedBy = revisionAt(exit);
        await checkAfter(exit);
        from = exit + 1;
      }
    } catch (error) {
      if (!(error instanceof OutOfRequests)) throw error;
      complete = false;
    }
  }
  const presentNow = latest >= 0 && has(seen.get(ids[latest]));
  return {
    first: stretches[0]?.first ?? null,
    last: presentNow ? sighting(latest) : complete ? (stretches.at(-1)?.last ?? null) : null,
    presentNow,
    stretches,
    complete,
    requests,
    revisionsRead: seen.size,
    revisionsSkipped: sorted.length - revisions.length,
  };
}
