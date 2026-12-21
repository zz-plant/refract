/**
 * An outside text against a page's history of wordings: which wording it
 * reads like (`closestText`), the terms the page dropped and never took back
 * (`droppedTerms`), and which of those the text still uses, and how long
 * after the drop (`termLag`).
 *
 * Like any comparison of words, this says which period of the page a text
 * reads like, not where its writer learned it. Pure: no network, no clock.
 */
import { diceCoefficient } from "./text-compare.js";
import { contentWords } from "./wording.js";

export interface ClosestTextOptions {
  /** The lowest score a clear match may have. */
  minScore: number;
  /** How far the best score must lead the next one. */
  margin: number;
  /** Decimal places to round each score to before comparing. Default: no rounding. */
  digits?: number;
  /** Passed to the default scorer's contentWords. */
  lang?: string;
  /** Scores the text against one candidate. Default: `contentWordOverlap`'s Dice score. */
  score?: (text: string, candidate: string) => number;
}

export interface ClosestText {
  /** Every candidate's score, in the candidates' order. */
  scores: number[];
  /** The clear match: the best score, at least `minScore` and `margin` ahead of the next. Null when none is clear. */
  best: { index: number; score: number } | null;
}

/**
 * Scores a text against each candidate and picks the clear match, if there
 * is one. On a tie the earlier candidate counts as best, so two candidates
 * tied at the top are never `margin` apart unless `margin` is 0.
 */
export function closestText(text: string, candidates: readonly string[], options: ClosestTextOptions): ClosestText {
  const customScore = options.score;
  const textWords = customScore ? undefined : contentWords(text, { lang: options.lang });
  const score =
    customScore ??
    ((_a: string, b: string) =>
      diceCoefficient(textWords as ReadonlySet<string>, contentWords(b, { lang: options.lang })));
  const scale = options.digits === undefined ? null : 10 ** options.digits;
  const scores = candidates.map((c) => {
    const s = score(text, c);
    return scale === null ? s : Math.round(s * scale) / scale;
  });
  if (!scores.length) return { scores, best: null };
  const order = scores.map((s, i) => ({ s, i })).sort((a, b) => b.s - a.s);
  const [first, second] = order;
  // With rounding, measure the gap in whole units of the last digit, so a gap of exactly `margin` counts.
  const ahead = (a: number, b: number) =>
    scale === null
      ? a - b >= options.margin
      : Math.round(a * scale) - Math.round(b * scale) >= options.margin * scale - 1e-9;
  const clear = first.s >= options.minScore && (!second || ahead(first.s, second.s));
  return { scores, best: clear ? { index: first.i, score: first.s } : null };
}

/** One wording of the page: its text, when it began and the revision that began it. */
export interface WordingRow {
  text: string;
  from: string;
  revId: number;
}

/** A term the page's wording no longer has. */
export interface DroppedTerm {
  /** As `termsOf` spelled it in the wording that last had it. */
  term: string;
  /** The key `termsOf` gave it. */
  key: string;
  /** When the change that last took it out began, and its revision. */
  droppedAt: string;
  revId: number;
  /** That change's position in the rows; the wording that still had it is the one before. */
  index: number;
}

/**
 * The terms a page's wordings dropped and never took back, oldest drop first
 * (then by term). `rows` are the wordings oldest first; `termsOf` gives a
 * text's terms, keyed so that two spellings of one term ("coercive",
 * "coercion") share a key, each with the spelling to show. A term counts as
 * dropped when a change took it out and no later wording put it back; the
 * date is the change that last took it out.
 */
export function droppedTerms(
  rows: readonly WordingRow[],
  termsOf: (text: string) => ReadonlyMap<string, string>,
): DroppedTerm[] {
  if (rows.length < 2) return [];
  const sets = rows.map((r) => termsOf(r.text));
  const last = new Map<string, DroppedTerm>();
  for (let i = 1; i < rows.length; i++) {
    for (const [key, term] of sets[i - 1]) {
      if (!sets[i].has(key)) last.set(key, { term, key, droppedAt: rows[i].from, revId: rows[i].revId, index: i });
    }
  }
  // Since `last` records each term's final drop, a term reappeared after its final drop
  // if and only if it is still present in the final wording.
  const finalSet = sets[sets.length - 1];
  for (const key of last.keys()) {
    if (finalSet.has(key)) last.delete(key);
  }
  // A fixed collation, so the order doesn't depend on the host's locale.
  return [...last.values()].sort(
    (a, b) => a.droppedAt.localeCompare(b.droppedAt, "en") || a.term.localeCompare(b.term, "en"),
  );
}

/** Whole days from the start of the UTC day the instant `from` falls on to `to`, rounded down. */
export function daysSinceDay(from: string, to: string): number {
  const day = Math.floor(Date.parse(from) / 86_400_000) * 86_400_000;
  return Math.floor((Date.parse(to) - day) / 86_400_000);
}

/** A dropped term a text still uses, and how long after the drop. */
export interface TermLag {
  term: string;
  droppedAt: string;
  /** `daysSinceDay(droppedAt, at)`. */
  days: number;
}

/**
 * The dropped terms a text dated `at` still uses, in `dropped`'s order.
 * `terms` holds the text's term keys (from the same `termsOf`). A drop less
 * than `minDays` before the text, counted by `daysSinceDay`, doesn't count:
 * by default 1, so a text from the day of the drop, which could predate it,
 * is left out.
 */
export function termLag(
  terms: { has(key: string): boolean },
  at: string,
  dropped: readonly Pick<DroppedTerm, "term" | "key" | "droppedAt">[],
  options: { minDays?: number } = {},
): TermLag[] {
  const minDays = options.minDays ?? 1;
  const atMs = Date.parse(at);
  const out: TermLag[] = [];
  for (let i = 0; i < dropped.length; i++) {
    const d = dropped[i];
    if (!terms.has(d.key)) continue;
    const day = Math.floor(Date.parse(d.droppedAt) / 86_400_000) * 86_400_000;
    const days = Math.floor((atMs - day) / 86_400_000);
    if (days >= minDays) {
      out.push({ term: d.term, droppedAt: d.droppedAt, days });
    }
  }
  return out;
}
