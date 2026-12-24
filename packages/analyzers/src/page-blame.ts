import type { Revision } from "@refract-org/evidence-graph";
import { buildActorSessionPseudonyms } from "./event-annotations.js";
import { sectionLocator, stripWikitextWithSections } from "./wikitext-parser.js";

const SENTENCE_SPLIT = /(?<=[.!?])\s+|\n{2,}/;

/** Provenance and survival record for one sentence present in the target revision. */
export interface SentenceBlame {
  /** Current text of the sentence in the target revision. */
  text: string;
  /** Section heading containing this sentence, or `"(lead)"`. */
  section: string;
  /** Earliest revision in the observed history that introduced this sentence (or its ancestor wording). */
  introducedRevId: number;
  /** Timestamp of `introducedRevId`. */
  introducedAt: string;
  /** Run-scoped pseudonymous actor label (`Actor_1`, …) for `introducedRevId`, when user metadata is present. */
  introducedActorPseudonym?: string;
  /** Text as originally introduced, included when the sentence was later modified. */
  originalText?: string;
  /** Most recent revision that modified the sentence's wording. */
  lastModifiedRevId: number;
  /** Timestamp of `lastModifiedRevId`. */
  lastModifiedAt: string;
  /** Number of wording modifications since introduction. */
  editCount: number;
  /** Number of times this sentence disappeared in an intermediate revision before returning. */
  removalCount: number;
  /** Number of times this sentence returned after disappearing (e.g., via revert or restoration). */
  reintroductionCount: number;
  /** Number of readable revisions in which this sentence was present, up to and including the target revision. */
  survivalRevisions: number;
  /** Milliseconds elapsed between `introducedAt` and the target revision's timestamp. */
  survivalMs: number;
}

/** Full-page deterministic provenance map ("git blame" for a revision history). */
export interface PageBlameResult {
  pageTitle: string;
  targetRevId: number;
  targetTimestamp: string;
  analyzedRevisions: number;
  sentences: SentenceBlame[];
}

/** Options for `blamePage`. */
export interface PageBlameOptions {
  /** Word-overlap ratio at or above which a changed sentence inherits the prior sentence's provenance. Default `0.8`. */
  similarityThreshold?: number;
  /** Stop at this revision ID instead of the latest readable revision. */
  targetRevId?: number;
}

interface BlameSentence {
  trimmed: string;
  norm: string;
  words: Set<string>;
  exactKey: string;
}

interface MutableProvenance {
  text: string;
  norm: string;
  words: Set<string>;
  exactKey: string;
  introducedRevId: number;
  introducedAt: string;
  introducedActorPseudonym?: string;
  originalText: string;
  lastModifiedRevId: number;
  lastModifiedAt: string;
  editCount: number;
  removalCount: number;
  reintroductionCount: number;
  survivalRevisions: number;
}

const MAX_BLAME_SENTENCE_POOL = 8192;

function splitSentences(plain: string, pool: Map<string, BlameSentence>): BlameSentence[] {
  const raw = plain.split(SENTENCE_SPLIT);
  const out: BlameSentence[] = [];
  for (let i = 0; i < raw.length; i++) {
    const trimmed = raw[i].trim();
    if (trimmed.length <= 20) continue;
    const cached = pool.get(trimmed);
    if (cached) {
      out.push(cached);
      continue;
    }
    const norm = trimmed.toLowerCase().replace(/\s+/g, " ");
    const words = new Set(norm.split(" ").filter(Boolean));
    const exactKey = [...words].sort().join(" ");
    const entry: BlameSentence = { trimmed, norm, words, exactKey };
    if (pool.size >= MAX_BLAME_SENTENCE_POOL) pool.clear();
    pool.set(trimmed, entry);
    out.push(entry);
  }
  return out;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  let inter = 0;
  for (const w of smaller) {
    if (larger.has(w)) inter++;
  }
  return inter / (a.size + b.size - inter);
}

/**
 * Attribute every surviving sentence in a page's target revision to the
 * earliest revision that introduced it, tracking wording edits, removals,
 * reintroductions (including blank-and-restore reverts), and survival duration.
 */
export function blamePage(revisions: readonly Revision[], options: PageBlameOptions = {}): PageBlameResult {
  const similarityThreshold = options.similarityThreshold ?? 0.8;
  const sorted = [...revisions]
    .filter((r) => r.contentAvailable !== false)
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  if (sorted.length === 0) {
    return {
      pageTitle: revisions[0]?.pageTitle ?? "",
      targetRevId: options.targetRevId ?? 0,
      targetTimestamp: "",
      analyzedRevisions: 0,
      sentences: [],
    };
  }

  let endIdx = sorted.length - 1;
  if (options.targetRevId !== undefined) {
    const idx = sorted.findIndex((r) => r.revId === options.targetRevId);
    if (idx >= 0) endIdx = idx;
  }
  const span = sorted.slice(0, endIdx + 1);
  const pseudonyms = buildActorSessionPseudonyms(span);

  let active: MutableProvenance[] = [];
  const removedByNorm = new Map<string, MutableProvenance>();
  const sentencePool = new Map<string, BlameSentence>();
  let targetStripped = stripWikitextWithSections(span[0].content);
  let prevContent = span[0].content;

  for (let r = 0; r < span.length; r++) {
    const rev = span[r];
    if (r > 0 && rev.content === prevContent) {
      for (let i = 0; i < active.length; i++) {
        active[i].survivalRevisions++;
      }
      continue;
    }
    prevContent = rev.content;
    const stripped = r === 0 ? targetStripped : stripWikitextWithSections(rev.content);
    if (r === span.length - 1) targetStripped = stripped;

    const current = splitSentences(stripped.text, sentencePool);
    const actor = rev.user ? pseudonyms.get(rev.user) : undefined;

    if (r === 0) {
      active = current.map((s) => ({
        text: s.trimmed,
        norm: s.norm,
        words: s.words,
        exactKey: s.exactKey,
        introducedRevId: rev.revId,
        introducedAt: rev.timestamp,
        introducedActorPseudonym: actor,
        originalText: s.trimmed,
        lastModifiedRevId: rev.revId,
        lastModifiedAt: rev.timestamp,
        editCount: 0,
        removalCount: 0,
        reintroductionCount: 0,
        survivalRevisions: 1,
      }));
      continue;
    }

    const matchedPrev = new Set<number>();
    const exactBuckets = new Map<string, { indices: number[]; cursor: number }>();
    for (let i = 0; i < active.length; i++) {
      const k = active[i].exactKey;
      if (!k) continue;
      const bucket = exactBuckets.get(k);
      if (bucket) bucket.indices.push(i);
      else exactBuckets.set(k, { indices: [i], cursor: 0 });
    }

    const nextActive: MutableProvenance[] = [];
    for (let j = 0; j < current.length; j++) {
      const s = current[j];
      let bestIdx = -1;
      let bestRatio = 0;

      if (s.exactKey) {
        const bucket = exactBuckets.get(s.exactKey);
        if (bucket) {
          while (bucket.cursor < bucket.indices.length) {
            const idx = bucket.indices[bucket.cursor++];
            if (matchedPrev.has(idx)) continue;
            bestIdx = idx;
            bestRatio = 1;
            break;
          }
        }
      }

      if (bestIdx < 0 && s.words.size > 0) {
        const aLen = s.words.size;
        for (let i = 0; i < active.length; i++) {
          if (matchedPrev.has(i)) continue;
          const bLen = active[i].words.size;
          if (bLen === 0) continue;
          if (Math.min(aLen, bLen) < Math.max(similarityThreshold, bestRatio) * Math.max(aLen, bLen) - 1e-12) continue;
          const ratio = jaccard(active[i].words, s.words);
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestIdx = i;
          }
        }
      }

      if (bestIdx >= 0 && bestRatio >= similarityThreshold) {
        matchedPrev.add(bestIdx);
        const prev = active[bestIdx];
        const modified = prev.norm !== s.norm;
        nextActive.push({
          ...prev,
          text: s.trimmed,
          norm: s.norm,
          words: s.words,
          exactKey: s.exactKey,
          lastModifiedRevId: modified ? rev.revId : prev.lastModifiedRevId,
          lastModifiedAt: modified ? rev.timestamp : prev.lastModifiedAt,
          editCount: modified ? prev.editCount + 1 : prev.editCount,
          survivalRevisions: prev.survivalRevisions + 1,
        });
        continue;
      }

      const revived = removedByNorm.get(s.norm);
      if (revived) {
        removedByNorm.delete(s.norm);
        nextActive.push({
          ...revived,
          text: s.trimmed,
          norm: s.norm,
          words: s.words,
          exactKey: s.exactKey,
          reintroductionCount: revived.reintroductionCount + 1,
          survivalRevisions: revived.survivalRevisions + 1,
        });
        continue;
      }

      nextActive.push({
        text: s.trimmed,
        norm: s.norm,
        words: s.words,
        exactKey: s.exactKey,
        introducedRevId: rev.revId,
        introducedAt: rev.timestamp,
        introducedActorPseudonym: actor,
        originalText: s.trimmed,
        lastModifiedRevId: rev.revId,
        lastModifiedAt: rev.timestamp,
        editCount: 0,
        removalCount: 0,
        reintroductionCount: 0,
        survivalRevisions: 1,
      });
    }

    for (let i = 0; i < active.length; i++) {
      if (matchedPrev.has(i)) continue;
      const dropped = active[i];
      dropped.removalCount++;
      removedByNorm.set(dropped.norm, dropped);
    }

    active = nextActive;
  }

  const target = span[span.length - 1];
  const targetMs = new Date(target.timestamp).getTime();
  const locate = sectionLocator(targetStripped);

  const sentences: SentenceBlame[] = active.map((entry) => ({
    text: entry.text,
    section: locate(entry.text),
    introducedRevId: entry.introducedRevId,
    introducedAt: entry.introducedAt,
    ...(entry.introducedActorPseudonym ? { introducedActorPseudonym: entry.introducedActorPseudonym } : {}),
    ...(entry.originalText !== entry.text ? { originalText: entry.originalText } : {}),
    lastModifiedRevId: entry.lastModifiedRevId,
    lastModifiedAt: entry.lastModifiedAt,
    editCount: entry.editCount,
    removalCount: entry.removalCount,
    reintroductionCount: entry.reintroductionCount,
    survivalRevisions: entry.survivalRevisions,
    survivalMs: Math.max(0, targetMs - new Date(entry.introducedAt).getTime()),
  }));

  return {
    pageTitle: target.pageTitle,
    targetRevId: target.revId,
    targetTimestamp: target.timestamp,
    analyzedRevisions: span.length,
    sentences,
  };
}
