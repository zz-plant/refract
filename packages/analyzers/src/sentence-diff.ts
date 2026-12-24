import { createHash } from "node:crypto";
import type { DeterministicFact, EvidenceEvent, Revision } from "@refract-org/evidence-graph";

/**
 * The share of distinct whitespace-separated words two sentences have in
 * common, ignoring case: the measure sentence events compare with
 * `similarityThreshold`. Punctuation stays on its word, so "Sun," and "Sun"
 * differ. Two strings with no words give NaN, which no threshold reaches.
 */
export function wordOverlapRatio(a: string, b: string): number {
  const wordsA = new Set(a.toLowerCase().split(/\s+/).filter(Boolean));
  const wordsB = new Set(b.toLowerCase().split(/\s+/).filter(Boolean));
  const intersection = new Set([...wordsA].filter((w) => wordsB.has(w)));
  const union = new Set([...wordsA, ...wordsB]);
  return intersection.size / union.size;
}

/** Compute word overlap ratio from two precomputed non-empty word sets. */
function wordSetOverlapRatio(wordsA: Set<string>, wordsB: Set<string>): number {
  if (wordsA.size === 0 || wordsB.size === 0) return Number.NaN;
  const [smaller, larger] = wordsA.size <= wordsB.size ? [wordsA, wordsB] : [wordsB, wordsA];
  let intersection = 0;
  for (const w of smaller) {
    if (larger.has(w)) intersection++;
  }
  const union = wordsA.size + wordsB.size - intersection;
  return intersection / union;
}

const SENTENCE_SPLIT = /(?:[.!?]\s+|[。！？؟]\s*|\n{2,})/;

export interface PreparedSentence {
  trimmed: string;
  norm: string;
  normHash: string;
  words: Set<string>;
  wordList: string[];
  exactKey: string;
}

const MAX_SENTENCE_POOL = 8192;

export function prepareSentences(plain: string, pool?: Map<string, PreparedSentence>): PreparedSentence[] {
  const raw = plain.split(SENTENCE_SPLIT);
  const prepared: PreparedSentence[] = [];
  for (let i = 0; i < raw.length; i++) {
    const trimmed = raw[i].trim();
    if (trimmed.length <= 20) continue;
    const cached = pool?.get(trimmed);
    if (cached) {
      prepared.push(cached);
      continue;
    }
    const norm = trimmed.toLowerCase().replace(/\s+/g, " ");
    const normHash = createHash("sha1").update(norm).digest("hex");
    const words = new Set(norm.split(" ").filter(Boolean));
    const wordList = [...words].sort();
    const entry: PreparedSentence = {
      trimmed,
      norm,
      normHash,
      words,
      wordList,
      exactKey: wordList.join(" "),
    };
    if (pool) {
      if (pool.size >= MAX_SENTENCE_POOL) pool.clear();
      pool.set(trimmed, entry);
    }
    prepared.push(entry);
  }
  return prepared;
}

/**
 * Exact prefix-filtering inverted index for Jaccard similarity >= threshold.
 *
 * For two non-empty sorted word sets A (size a) and B (size b),
 * |A ∩ B| / (a + b - |A ∩ B|) >= t implies |A ∩ B| >= t * a and |A ∩ B| >= t * b.
 * Therefore A's first (a - ceil(t * a) + 1) words and B's first (b - ceil(t * b) + 1)
 * words must share at least one word under the same total order.
 */
function buildPrefixIndex(
  beforePrepared: readonly PreparedSentence[],
  threshold: number,
  matchedBeforeIndices: ReadonlySet<number>,
): Map<string, number[]> {
  const index = new Map<string, number[]>();
  for (let i = 0; i < beforePrepared.length; i++) {
    if (matchedBeforeIndices.has(i)) continue;
    const wordList = beforePrepared[i].wordList;
    const len = wordList.length;
    if (len === 0) continue;
    const minOverlap = Math.max(1, Math.min(len, Math.ceil(threshold * len - 1e-9)));
    const prefixLen = len - minOverlap + 1;
    for (let k = 0; k < prefixLen; k++) {
      const w = wordList[k];
      const list = index.get(w);
      if (list) list.push(i);
      else index.set(w, [i]);
    }
  }
  return index;
}

/** Compute sentence-level diffs between two revisions (additions, removals, modifications). */
export function diffSentences(
  before: Revision,
  after: Revision,
  getStripped: (rev: Revision) => string,
  getPrepared: (rev: Revision) => PreparedSentence[],
  getSectionOf: (rev: Revision) => (plainText: string) => string,
  allSeenSentences: Set<string>,
  similarityThreshold: number,
  isBrief: boolean,
  extraFacts: DeterministicFact[],
): EvidenceEvent[] {
  const beforePlain = getStripped(before);
  const afterPlain = getStripped(after);
  const afterPrepared = getPrepared(after);

  if (beforePlain === afterPlain) {
    for (let i = 0; i < afterPrepared.length; i++) {
      const h = afterPrepared[i].normHash;
      if (h) allSeenSentences.add(h);
    }
    return [];
  }

  const events: EvidenceEvent[] = [];
  const beforePrepared = getPrepared(before);

  const sectionBefore = getSectionOf(before);
  const sectionAfter = getSectionOf(after);

  const matchedBeforeIndices = new Set<number>();

  // O(1) bucket index for exact word-set matches (wordOverlapRatio === 1.0) with cursor.
  const exactWordSetBuckets = new Map<string, { indices: number[]; cursor: number }>();
  for (let i = 0; i < beforePrepared.length; i++) {
    const bp = beforePrepared[i];
    if (bp.wordList.length > 0) {
      const bucket = exactWordSetBuckets.get(bp.exactKey);
      if (bucket) bucket.indices.push(i);
      else exactWordSetBuckets.set(bp.exactKey, { indices: [i], cursor: 0 });
    }
  }

  // Built lazily on the first fuzzy lookup (only when an after-sentence misses exact buckets).
  let prefixIndex: Map<string, number[]> | undefined;
  let seenStamp: Int32Array | undefined;
  let queryStamp = 0;

  for (let j = 0; j < afterPrepared.length; j++) {
    const ap = afterPrepared[j];
    const trimmed = ap.trimmed;
    const normAfter = ap.norm;
    const afterWords = ap.words;
    const afterLen = ap.wordList.length;

    let bestMatchIdx = -1;
    let bestRatio = 0;

    if (afterLen > 0) {
      const bucket = exactWordSetBuckets.get(ap.exactKey);
      if (bucket) {
        while (bucket.cursor < bucket.indices.length) {
          const candidateIdx = bucket.indices[bucket.cursor++];
          if (matchedBeforeIndices.has(candidateIdx)) continue;
          bestMatchIdx = candidateIdx;
          bestRatio = 1;
          break;
        }
      }
    }

    if (bestMatchIdx < 0 && beforePrepared.length > 0 && afterLen > 0) {
      if (similarityThreshold > 0) {
        if (!prefixIndex) {
          prefixIndex = buildPrefixIndex(beforePrepared, similarityThreshold, matchedBeforeIndices);
          seenStamp = new Int32Array(beforePrepared.length);
        }
        const stamps = seenStamp as Int32Array;
        queryStamp++;
        const minB = Math.ceil(similarityThreshold * afterLen - 1e-9);
        const maxB = Math.floor(afterLen / similarityThreshold + 1e-9);
        const minOverlapA = Math.max(1, Math.min(afterLen, Math.ceil(similarityThreshold * afterLen - 1e-9)));
        const prefixLenA = afterLen - minOverlapA + 1;

        for (let k = 0; k < prefixLenA; k++) {
          const posting: number[] | undefined = prefixIndex.get(ap.wordList[k]);
          if (!posting) continue;
          for (let p = 0; p < posting.length; p++) {
            const idx = posting[p];
            if (stamps[idx] === queryStamp || matchedBeforeIndices.has(idx)) continue;
            stamps[idx] = queryStamp;
            const bWords = beforePrepared[idx].words;
            const bLen = bWords.size;
            if (bLen < minB || bLen > maxB) continue;
            const minAB = afterLen < bLen ? afterLen : bLen;
            const maxAB = afterLen > bLen ? afterLen : bLen;
            if (minAB < bestRatio * maxAB - 1e-12) continue;
            const ratio = wordSetOverlapRatio(bWords, afterWords);
            if (ratio > bestRatio || (ratio === bestRatio && (bestMatchIdx < 0 || idx < bestMatchIdx))) {
              bestRatio = ratio;
              bestMatchIdx = idx;
            }
          }
        }
      } else {
        for (let i = 0; i < beforePrepared.length; i++) {
          if (matchedBeforeIndices.has(i)) continue;
          const ratio = wordSetOverlapRatio(beforePrepared[i].words, afterWords);
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestMatchIdx = i;
          }
        }
      }
    }

    if (bestMatchIdx >= 0 && bestRatio >= similarityThreshold) {
      matchedBeforeIndices.add(bestMatchIdx);
      if (beforePrepared[bestMatchIdx].norm !== normAfter) {
        const section = sectionAfter(trimmed);
        events.push({
          eventType: "sentence_modified",
          fromRevisionId: before.revId,
          toRevisionId: after.revId,
          section,
          before: isBrief ? "" : beforePrepared[bestMatchIdx].trimmed,
          after: isBrief ? "" : trimmed,
          deterministicFacts: [
            { fact: "sentence_modified", detail: `sentence_length=${trimmed.length}` },
            ...extraFacts,
          ],
          layer: "observed",
          timestamp: after.timestamp,
        });
      }
    } else {
      const wasSeenBefore = allSeenSentences.has(ap.normHash);
      const section = sectionAfter(trimmed);
      events.push({
        eventType: wasSeenBefore ? "sentence_reintroduced" : "sentence_first_seen",
        fromRevisionId: before.revId,
        toRevisionId: after.revId,
        section,
        before: "",
        after: isBrief ? "" : trimmed,
        deterministicFacts: [{ fact: "claim_detected", detail: `sentence_length=${trimmed.length}` }, ...extraFacts],
        layer: "observed",
        timestamp: after.timestamp,
      });
    }
  }

  for (let i = 0; i < beforePrepared.length; i++) {
    if (matchedBeforeIndices.has(i)) continue;
    const trimmed = beforePrepared[i].trimmed;
    const section = sectionBefore(trimmed);
    events.push({
      eventType: "sentence_removed",
      fromRevisionId: before.revId,
      toRevisionId: after.revId,
      section,
      before: isBrief ? "" : trimmed,
      after: "",
      deterministicFacts: [{ fact: "sentence_removed", detail: `sentence_length=${trimmed.length}` }, ...extraFacts],
      layer: "observed",
      timestamp: after.timestamp,
    });
  }

  for (let i = 0; i < afterPrepared.length; i++) {
    const h = afterPrepared[i].normHash;
    if (h) allSeenSentences.add(h);
  }

  return events;
}
