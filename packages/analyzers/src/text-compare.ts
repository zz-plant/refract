/**
 * Comparing texts word by word and sentence by sentence: the share of content
 * words two texts have in common (Dice's coefficient), a word-level diff and
 * the one stretch it changed, a paragraph's sentences, the sentences one
 * version of a passage added and took out with the rewordings paired up, and
 * wordings that came back after another replaced them.
 *
 * Deterministic and Worker-safe: no network, no Node APIs.
 */
import { contentWords, sameWording } from "./wording.js";

/**
 * Dice's coefficient of two sets of words: twice the words both have over the
 * words each has. 0 when both are empty.
 */
export function diceCoefficient(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  const total = a.size + b.size;
  if (!total) return 0;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  let shared = 0;
  for (const w of smaller) if (larger.has(w)) shared++;
  return (2 * shared) / total;
}

/**
 * Dice's coefficient over two texts' content words (see contentWords), with
 * the words only one of them has, in their text's order.
 */
export function contentWordOverlap(
  a: string,
  b: string,
  options: { lang?: string } = {},
): { score: number; onlyA: string[]; onlyB: string[] } {
  const sa = contentWords(a, options);
  const sb = contentWords(b, options);
  return {
    score: diceCoefficient(sa, sb),
    onlyA: [...sa].filter((w) => !sb.has(w)),
    onlyB: [...sb].filter((w) => !sa.has(w)),
  };
}

/** One run of a word diff. */
export interface DiffPart {
  op: "same" | "del" | "add";
  /** Includes the space before it, if any. */
  text: string;
}

const SPACE_SPLIT = /(\s+)/;
const LEADING_SPACE = /^\s/;
const TOKEN_RE = /[\p{L}\p{N}]+(?:['’.\-–][\p{L}\p{N}]+)*|\S/gu;

/** Words (with inner apostrophes, hyphens and dots) and single punctuation marks, each with the space before it. */
function tokens(s: string): string[] {
  // Split on the spaces first: one pattern with leading \s* rescans every run of spaces it can't end a token in.
  const out: string[] = [];
  let space = "";
  for (const chunk of s.split(SPACE_SPLIT)) {
    if (!chunk) continue;
    if (LEADING_SPACE.test(chunk)) {
      space = chunk;
      continue;
    }
    for (const t of chunk.match(TOKEN_RE) ?? []) {
      out.push(space + t);
      space = "";
    }
  }
  return out;
}

/** A word-level diff from one sentence to the next: longest common subsequence of words, runs merged. */
export function wordDiff(before: string, after: string): DiffPart[] {
  if (before === after) return before ? [{ op: "same", text: before }] : [];
  const a = tokens(before);
  const b = tokens(after);
  const aKeys = a.map((t) => t.trim());
  const bKeys = b.map((t) => t.trim());

  // Trim the common prefix and suffix first: most edits change a small middle span.
  let pre = 0;
  const minLen = Math.min(a.length, b.length);
  while (pre < minLen && aKeys[pre] === bKeys[pre]) pre++;
  let suf = 0;
  while (suf < minLen - pre && aKeys[a.length - 1 - suf] === bKeys[b.length - 1 - suf]) suf++;

  const aMidLen = a.length - pre - suf;
  const bMidLen = b.length - pre - suf;
  const stride = bMidLen + 1;
  const lcs = new Uint16Array((aMidLen + 1) * stride);
  for (let i = aMidLen - 1; i >= 0; i--) {
    const ak = aKeys[pre + i];
    const rowOff = i * stride;
    const nextOff = (i + 1) * stride;
    for (let j = bMidLen - 1; j >= 0; j--) {
      lcs[rowOff + j] =
        ak === bKeys[pre + j] ? lcs[nextOff + j + 1] + 1 : Math.max(lcs[nextOff + j], lcs[rowOff + j + 1]);
    }
  }

  const parts: DiffPart[] = [];
  const push = (op: DiffPart["op"], token: string, first: boolean) => {
    const last = parts[parts.length - 1];
    // A sentence's first word can follow the other sentence's words here, so it needs the space it never had.
    const text = first && last ? ` ${token}` : token;
    if (last?.op === op) last.text += text;
    else parts.push({ op, text });
  };
  for (let p = 0; p < pre; p++) push("same", b[p], p === 0);
  let i = 0;
  let j = 0;
  while (i < aMidLen || j < bMidLen) {
    if (i < aMidLen && j < bMidLen && aKeys[pre + i] === bKeys[pre + j]) {
      push("same", b[pre + j], pre + j === 0);
      i++;
      j++;
    } else if (j >= bMidLen || (i < aMidLen && lcs[(i + 1) * stride + j] >= lcs[i * stride + j + 1])) {
      push("del", a[pre + i], pre + i === 0);
      i++;
    } else {
      push("add", b[pre + j], pre + j === 0);
      j++;
    }
  }
  for (let s = 0; s < suf; s++) {
    const idx = b.length - suf + s;
    push("same", b[idx], idx === 0);
  }
  return parts;
}

/**
 * The one stretch of words a change took out and the one it put in, or null
 * when it changed more than one stretch, or nothing. Punctuation alone between
 * two changed stretches doesn't part them, and each stretch is given as its
 * words, without the punctuation between or around them. With `maxWords` or
 * `maxChars`, a longer stretch on either side is null.
 */
export function changedSpan(
  before: string,
  after: string,
  options: { maxWords?: number; maxChars?: number } = {},
): { del: string; add: string } | null {
  const parts = wordDiff(before.trim(), after.trim());
  const hunks: { del: string[]; add: string[] }[] = [];
  let open = false;
  for (const p of parts) {
    if (p.op === "same") {
      if (/[\p{L}\p{N}]/u.test(p.text)) open = false;
      continue;
    }
    if (!open) hunks.push({ del: [], add: [] });
    open = true;
    hunks[hunks.length - 1][p.op].push(p.text.trim());
  }
  if (hunks.length !== 1) return null;
  const clean = (xs: string[]) => xs.join(" ").replace(/^[\s,;:.]+|[\s,;:.]+$/g, "");
  const del = clean(hunks[0].del);
  const add = clean(hunks[0].add);
  const { maxWords = Number.POSITIVE_INFINITY, maxChars = Number.POSITIVE_INFINITY } = options;
  const short = (s: string) => s.split(/\s+/).filter(Boolean).length <= maxWords && s.length <= maxChars;
  if (!(del || add) || !short(del) || !short(add)) return null;
  return { del, add };
}

const SENTENCE_BREAK = /(?<=[.!?])\s+(?=[A-Z"'“(\d])/;

/**
 * A full stop that ends an abbreviation or an initial rather than a sentence:
 * "Warner Bros. Discovery", "Acme Inc. said", "J. R. R. Tolkien", "the U.S.
 * Senate". A sentence that really ends in one runs into the next, which costs
 * a longer sentence, not a false change.
 */
const ABBREVIATION =
  /(?:^|[\s(.])(?:Bros|Inc|Co|Corp|Ltd|Plc|Jr|Sr|Dr|Mr|Mrs|Ms|St|Mt|Ft|No|Nos|vs|Gen|Gov|Sen|Rep|Lt|Col|Capt|Sgt|Prof|Rev|Hon|approx|ca|cf|al|Jan|Feb|Mar|Apr|Aug|Sept?|Oct|Nov|Dec|[A-Z])\.$/;

/**
 * A paragraph's sentences, not broken after an abbreviation or an initial,
 * trimmed. Those shorter than `minLength` (default 1) are left out.
 */
export function splitSentences(paragraph: string, options: { minLength?: number } = {}): string[] {
  const min = options.minLength ?? 1;
  const out: string[] = [];
  for (const piece of paragraph.split(SENTENCE_BREAK)) {
    if (out.length && ABBREVIATION.test(out[out.length - 1])) out[out.length - 1] += ` ${piece}`;
    else out.push(piece);
  }
  return out.map((s) => s.trim()).filter((s) => s.length >= min);
}

/** The sentences one version of a passage added, and the ones it took out. */
export interface SentenceChange {
  added: string[];
  removed: string[];
}

/** Whether `list[i]` has a counterpart in `other`: one sentence, or two of either side run together. */
function matched(
  list: readonly string[],
  i: number,
  other: readonly string[],
  otherSet: ReadonlySet<string>,
  same: (a: string, b: string) => boolean,
): boolean {
  const s = list[i];
  if (otherSet.has(s)) return true;
  if (other.some((o) => same(s, o))) return true;
  // Split: s became two adjacent sentences.
  for (let j = 0; j + 1 < other.length; j++) if (same(s, `${other[j]} ${other[j + 1]}`)) return true;
  // Merged: s and a neighbour became one sentence.
  const withNext = i + 1 < list.length ? `${s} ${list[i + 1]}` : null;
  const withPrev = i > 0 ? `${list[i - 1]} ${s}` : null;
  return other.some((o) => (withNext !== null && same(withNext, o)) || (withPrev !== null && same(withPrev, o)));
}

/**
 * Every sentence `after` added to `before` and every one it took out, in their
 * order; both empty when the passage held. Two sentences are one when
 * sameWording says so at `threshold` (default 0.9), so a copyedit isn't a
 * change, and two sentences merged into one, or one split into two, aren't
 * either.
 */
export function sentenceDiff(
  before: readonly string[],
  after: readonly string[],
  options: { threshold?: number; lang?: string } = {},
): SentenceChange {
  const same = (a: string, b: string) => sameWording(a, b, { threshold: options.threshold ?? 0.9, lang: options.lang });
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  return {
    added: after.filter((_, i) => !matched(after, i, before, beforeSet, same)),
    removed: before.filter((_, i) => !matched(before, i, after, afterSet, same)),
  };
}

/** A sentence taken out and the added one that rewords it. */
export interface Rewording {
  from: string;
  to: string;
}

/**
 * Each sentence taken out paired with the added sentence that rewords it,
 * closest pairs first: a pair counts when the two share at least `minScore`
 * (default 0.5) of their content words by Dice's coefficient. What pairs with
 * nothing stays added or taken out. Pairs come in the order of the sentences
 * taken out.
 */
export function pairRewordings(
  change: SentenceChange,
  options: { minScore?: number; lang?: string } = {},
): { reworded: Rewording[]; added: string[]; removed: string[] } {
  const min = options.minScore ?? 0.5;
  const words = (s: string) => contentWords(s, { lang: options.lang });
  const scored: { i: number; j: number; score: number }[] = [];
  const added = change.added.map(words);
  change.removed.forEach((r, i) => {
    const w = words(r);
    added.forEach((a, j) => {
      const score = diceCoefficient(w, a);
      if (score >= min) scored.push({ i, j, score });
    });
  });
  scored.sort((x, y) => y.score - x.score);
  const usedR = new Set<number>();
  const usedA = new Set<number>();
  const reworded: (Rewording & { i: number })[] = [];
  for (const { i, j } of scored) {
    if (usedR.has(i) || usedA.has(j)) continue;
    usedR.add(i);
    usedA.add(j);
    reworded.push({ i, from: change.removed[i], to: change.added[j] });
  }
  return {
    reworded: reworded.sort((x, y) => x.i - y.i).map(({ from, to }) => ({ from, to })),
    added: change.added.filter((_, j) => !usedA.has(j)),
    removed: change.removed.filter((_, i) => !usedR.has(i)),
  };
}

/** A wording that came back after a different one replaced it. */
export interface Recurrence {
  text: string;
  /** How many times it came back. */
  times: number;
  /** The revision each return began at. */
  revIds: number[];
}

/**
 * Wordings in a sequence (oldest first) that recur after a different one came
 * between, most returns first. Two wordings are one when `same` says so; by
 * default sameWording at its own threshold.
 */
export function recurrences(
  seq: readonly { text: string; revId: number }[],
  options: { same?: (a: string, b: string) => boolean } = {},
): Recurrence[] {
  const same = options.same ?? ((a: string, b: string) => sameWording(a, b));
  const found: Recurrence[] = [];
  for (let i = 2; i < seq.length; i++) {
    const s = seq[i];
    if (same(seq[i - 1].text, s.text)) continue;
    let before = false;
    for (let k = 0; k < i - 1; k++) {
      if (same(seq[k].text, s.text)) {
        before = true;
        break;
      }
    }
    if (!before) continue;
    const known = found.find((f) => same(f.text, s.text));
    if (known) {
      known.times++;
      known.revIds.push(s.revId);
    } else found.push({ text: s.text, times: 1, revIds: [s.revId] });
  }
  return found.sort((a, b) => b.times - a.times);
}
