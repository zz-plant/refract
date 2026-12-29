/**
 * Compares the edits Refract credits with adding and removing words with the ones WikiWho does, over
 * fixed ranges of five English Wikipedia pages, and prints the table in docs/benchmarks/wikiwho.md.
 *
 *   bun scripts/benchmark-wikiwho.ts [--misses]     (needs `bun run build` first, and access to both services)
 *
 * --misses also lists, on stderr, the words the two disagree on.
 *
 * WikiWho follows every token of a page and says which revision it came in with and which ones took it
 * out. Refract compares each revision with the one before and lists changed sentences, citations,
 * templates, links and categories. So the two can be compared on one question: which edit added, or
 * removed, this word? benchmarks.yml runs this when the script changes, for anyone whose own machine
 * can't reach the two services.
 */
import { buildRevisionEvents, wordDiff } from "@refract-org/analyzers";
import type { EvidenceEvent } from "@refract-org/evidence-graph";
import { MediaWikiClient } from "@refract-org/ingestion";

export const RANGES = [
  { page: "Bitcoin", from: 345930425, to: 369393212 },
  { page: "GPT-4", from: 1358825976, to: 1368364186 },
  { page: "CRISPR", from: 1356786191, to: 1369215477 },
  { page: "Earth", from: 1356657927, to: 1370989416 },
  { page: "Climate change", from: 1357748826, to: 1371527404 },
];

const USER_AGENT = "RefractBenchmark/1.0 (https://github.com/zz-plant/refract)";

export interface Token {
  str: string;
  o_rev_id: number;
  /** Revisions that took the token out, oldest first. */
  out: number[];
}
type Bag = Map<string, number>;

/** Words as both sides can count them: lower case, letters and digits, markup and punctuation dropped. */
export function toWords(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}
function bag(words: Iterable<string>): Bag {
  const counts: Bag = new Map();
  for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
  return counts;
}
const size = (words: Bag) => [...words.values()].reduce((sum, n) => sum + n, 0);

/** How many words of `a` are also in `b`, each counted as often as it is in both. */
export function overlap(a: Bag, b: Bag): number {
  let shared = 0;
  for (const [word, n] of a) shared += Math.min(n, b.get(word) ?? 0);
  return shared;
}

/** WikiWho's tokens by the revision that `edit` names for each, as words. */
export function byEdit(tokens: readonly Token[], edit: (token: Token) => number | undefined): Map<number, Bag> {
  const words = new Map<number, string[]>();
  for (const token of tokens) {
    const revision = edit(token);
    if (revision === undefined) continue;
    const list = words.get(revision) ?? [];
    list.push(...toWords(token.str));
    words.set(revision, list);
  }
  return new Map([...words].map(([revision, list]) => [revision, bag(list)]));
}

/** The words Refract's events at one revision say were added or removed. */
export function changedWords(events: readonly EvidenceEvent[], op: "add" | "del"): Bag {
  const words: string[] = [];
  for (const { eventType, before, after } of events) {
    // This event carries the whole section, changed or not. The others say what changed in it.
    if (eventType === "section_reorganized") continue;
    for (const part of wordDiff(before, after)) if (part.op === op) words.push(...toWords(part.text));
  }
  return bag(words);
}

export interface Agreement {
  agreed: number;
  total: number;
  /** The words Refract didn't report at the edit WikiWho names, by edit. */
  misses: Array<{ revision: number; count: number; words: string[] }>;
}

/** Of the words WikiWho dates to an edit in the range, how many Refract reports at that same edit. */
export function agreement(wikiwho: Map<number, Bag>, events: readonly EvidenceEvent[], op: "add" | "del"): Agreement {
  const result: Agreement = { agreed: 0, total: 0, misses: [] };
  for (const [revision, words] of wikiwho) {
    const reported = changedWords(
      events.filter(({ toRevisionId }) => toRevisionId === revision),
      op,
    );
    const agreed = overlap(words, reported);
    result.agreed += agreed;
    result.total += size(words);
    if (agreed < size(words)) {
      const missed = [...words].filter(([word, n]) => n > (reported.get(word) ?? 0)).map(([word]) => word);
      result.misses.push({ revision, count: size(words) - agreed, words: missed });
    }
  }
  return result;
}

async function wikiwhoTokens(page: string, revision: number): Promise<Token[]> {
  const url = `https://wikiwho.wmcloud.org/en/api/v1.0.0-beta/rev_content/${encodeURIComponent(page)}/${revision}/?o_rev_id=true&editor=false&token_id=false&in=false&out=true`;
  let response: Response;
  // WikiWho works a long page out when it is first asked for, and answers 408 until it has.
  for (let attempt = 1; ; attempt++) {
    response = await fetch(url, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(60_000) });
    if (response.ok) break;
    if (response.status !== 408 || attempt === 3)
      throw new Error(`WikiWho answered ${response.status} for ${page} at ${revision}`);
    await new Promise((done) => setTimeout(done, 10_000));
  }
  const { revisions } = (await response.json()) as { revisions: Array<Record<string, { tokens: Token[] }>> };
  return revisions[0][String(revision)].tokens;
}

const percent = ({ agreed, total }: Pick<Agreement, "agreed" | "total">) =>
  total === 0
    ? "–"
    : `${((100 * agreed) / total).toFixed(1)}% (${agreed.toLocaleString("en-US")} of ${total.toLocaleString("en-US")})`;

async function compare({ page, from, to }: (typeof RANGES)[number], client: MediaWikiClient) {
  const revisions = await client.fetchRevisions(page, { direction: "newer", startRevId: from, endRevId: to });
  const events = buildRevisionEvents(revisions);
  const inRange = new Set(revisions.slice(1).map(({ revId }) => revId));
  const within = (revision?: number) => (revision && inRange.has(revision) ? revision : undefined);
  const [atEnd, atStart] = [await wikiwhoTokens(page, to), await wikiwhoTokens(page, from)];
  return {
    edits: inRange.size,
    // Words on the page at the end, by the edit that brought them in.
    added: agreement(
      byEdit(atEnd, ({ o_rev_id }) => within(o_rev_id)),
      events,
      "add",
    ),
    // Words on the page at the start, by the first edit that took them out.
    removed: agreement(
      byEdit(atStart, ({ out }) => within(out.find((revision) => revision > from))),
      events,
      "del",
    ),
  };
}

if (import.meta.main) {
  const client = new MediaWikiClient({ userAgent: USER_AGENT });
  const results = await Promise.allSettled(RANGES.map((range) => compare(range, client)));
  const sums = { added: { agreed: 0, total: 0 }, removed: { agreed: 0, total: 0 } };
  console.log("| Page | Edits | Words added: same edit | Words removed: same edit |\n|---|---|---|---|");
  for (const [i, { page }] of RANGES.entries()) {
    const result = results[i];
    if (result.status === "rejected") {
      console.log(
        `| ${page} | not measured: ${result.reason instanceof Error ? result.reason.message : result.reason} | | |`,
      );
      process.exitCode = 1;
      continue;
    }
    const { edits, added, removed } = result.value;
    for (const [op, one] of Object.entries({ added, removed })) {
      sums[op as keyof typeof sums].agreed += one.agreed;
      sums[op as keyof typeof sums].total += one.total;
      if (process.argv.includes("--misses"))
        for (const { revision, count, words } of one.misses)
          console.error(`${page} ${op} ${revision} (${count}): ${words.join(" ").slice(0, 400)}`);
    }
    console.log(`| ${page} | ${edits} | ${percent(added)} | ${percent(removed)} |`);
  }
  console.log(`| All | | ${percent(sums.added)} | ${percent(sums.removed)} |`);
}
