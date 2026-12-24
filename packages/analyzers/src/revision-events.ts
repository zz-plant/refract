import { createHash } from "node:crypto";
import type {
  ActorCohortSummary,
  DeterministicFact,
  EvidenceEvent,
  EvidenceLayer,
  Revision,
  Section,
} from "@refract-org/evidence-graph";
import { EVENT_SCHEMA_VERSION, redactEditorIdentity } from "@refract-org/evidence-graph";
import { diffCategories, extractCategories } from "./category-tracker.js";
import {
  type CitationAnchors,
  citationDomain,
  citationKey,
  citationTracker,
  extractCitationAnchors,
  normalizeAnchor,
} from "./citation-tracker.js";
import type { CitationChange, CitationRef, Template, TemplateType } from "./index.js";
import type { ProtectionLogRecord } from "./protection-tracker.js";
import { revertDetector } from "./revert-detector.js";
import { sectionDiffer } from "./section-differ.js";
import {
  computeCertaintyProfile,
  computeContentChange,
  computeDirectionSignal,
  computeEditMagnitude,
  extractKeyTerms,
  extractQuantitativeFindings,
} from "./semantic-enrichment.js";
import { buildParamChangeEvents, templateTracker } from "./template-tracker.js";
import { diffWikilinks, extractWikilinks } from "./wikilink-extractor.js";
import { type StrippedWikitext, sectionLocator, stripWikitextWithSections } from "./wikitext-parser.js";

/** What the per-pair diffs read from one revision's wikitext. */
export interface ParsedContent {
  sections: Section[];
  citations: CitationRef[];
  wikilinks: string[];
  categories: string[];
  templates: Template[];
}

/**
 * How much of each change an event carries. `brief` blanks the before and
 * after text of content events; `forensic` adds both revisions' full wikitext
 * as facts on every event of the pair; `detailed` does neither.
 */
export type RevisionEventDepth = "brief" | "detailed" | "forensic";

export interface RevisionEventOptions {
  /** Default `detailed`. */
  depth?: RevisionEventDepth;
  /** Word-overlap ratio at or above which a changed sentence counts as modified rather than removed and added. Default 0.8. */
  similarityThreshold?: number;
  /** The page's protection log. An entry becomes an event on the pair whose span contains it: after the earlier revision, up to and including the later one. */
  protectionLogs?: readonly ProtectionLogRecord[];
  /**
   * How a heading that disappears while another appears is read. `exact`
   * (default) reports one renamed section when the text under it is identical;
   * `similarity` also when its word overlap reaches `similarityThreshold`;
   * `none` reports a removed and an added section.
   */
  sectionRename?: "exact" | "similarity" | "none";
  /** Edit-summary patterns that mark a revision as a revert. Default: the revert detector's built-in patterns. */
  revertPatterns?: RegExp[];
}

function templateTypeToPolicyDimension(type: TemplateType): string | null {
  switch (type) {
    case "citation":
      return "verifiability";
    case "neutrality":
      return "npov";
    case "blp":
      return "blp";
    case "dispute":
      return "due_weight";
    case "protection":
      return "protection";
    default:
      return null;
  }
}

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

/** Extract the sections, citations, wikilinks, categories and templates the diffs compare. */
export function parseContent(wikitext: string): ParsedContent {
  return {
    sections: sectionDiffer.extractSections(wikitext),
    citations: citationTracker.extractCitations(wikitext),
    wikilinks: extractWikilinks(wikitext),
    categories: extractCategories(wikitext),
    templates: templateTracker.extractTemplates(wikitext),
  };
}

/**
 * The section whose text contains `raw`: its title, `(lead)` for the lead, and
 * `body` when no section holds it. A reference repeated verbatim in several
 * sections is placed in the first.
 */
function sectionContaining(sections: Section[], raw: string | undefined): string {
  if (!raw) return "body";
  const holder = sections.find((s) => s.content.includes(raw));
  return holder ? holder.title || "(lead)" : "body";
}

/** At most this many anchors are listed on one citation event; a much-reused named reference would list dozens. */
const MAX_ANCHOR_FACTS = 5;

/**
 * What a citation event says about the source and the prose it supports.
 *
 * `citation_source` names the cited URL's domain and the URL. Each
 * `citation_anchor` is a passage the reference follows: in the later revision
 * for an added or replaced reference, in the earlier one for a removed one.
 * On a removed reference, `citation_anchor_status` says how many of those
 * passages are still in the later revision's prose (`kept`) and how many of
 * those no other reference follows any more (`unsourced`): a passage that
 * outlived its citation. Anchor text is left out at brief depth; the counts
 * are not.
 */
function citationFacts(
  cit: CitationChange,
  before: Revision,
  after: Revision,
  getAnchors: (rev: Revision) => CitationAnchors,
  isBrief: boolean,
): DeterministicFact[] {
  const facts: DeterministicFact[] = [];
  const ref = cit.type === "removed" ? cit.before : cit.after;
  if (!ref) return facts;
  const domain = citationDomain(ref.url);
  if (ref.url) facts.push({ fact: "citation_source", detail: `domain=${domain ?? "unknown"} url=${ref.url}` });

  const own = getAnchors(cit.type === "removed" ? before : after);
  const anchors = own.byKey.get(citationKey(ref)) ?? [];
  if (!isBrief) {
    for (const anchor of anchors.slice(0, MAX_ANCHOR_FACTS)) facts.push({ fact: "citation_anchor", detail: anchor });
    if (anchors.length > MAX_ANCHOR_FACTS)
      facts.push({ fact: "citation_anchors_omitted", detail: String(anchors.length - MAX_ANCHOR_FACTS) });
  }

  if (cit.type === "removed") {
    const later = getAnchors(after);
    let kept = 0;
    let unsourced = 0;
    for (const anchor of anchors) {
      const normalized = normalizeAnchor(anchor);
      if (!later.normalizedProse.includes(normalized)) continue;
      kept++;
      if ((later.citationsPerAnchor.get(normalized) ?? 0) === 0) unsourced++;
    }
    facts.push({
      fact: "citation_anchor_status",
      detail: `anchors=${anchors.length} kept=${kept} unsourced=${unsourced}`,
    });
  }
  return facts;
}

/** Diff sections, citations, wikilinks, categories, and lead structure between two revisions. */
export function computeStructuralDiffs(
  before: Revision,
  after: Revision,
  beforeParsed: ParsedContent,
  afterParsed: ParsedContent,
  isBrief: boolean,
  extraFacts: DeterministicFact[],
  sectionOptions?: { renameDetection?: "exact" | "similarity" | "none"; similarityThreshold?: number },
  getAnchors: (rev: Revision) => CitationAnchors = (rev) => extractCitationAnchors(rev.content),
): EvidenceEvent[] {
  const events: EvidenceEvent[] = [];

  const sectionChanges = sectionDiffer.diffSections(beforeParsed.sections, afterParsed.sections, sectionOptions);
  const citationChanges = citationTracker.diffCitations(beforeParsed.citations, afterParsed.citations);
  const wikilinkChanges = diffWikilinks(beforeParsed.wikilinks, afterParsed.wikilinks);
  const categoryChanges = diffCategories(beforeParsed.categories, afterParsed.categories);

  for (const cit of citationChanges) {
    if (cit.type === "unchanged") continue;
    const layer: EvidenceLayer = "observed";
    // Where the reference sits: in the later revision for one added or
    // replaced, in the earlier one for one removed.
    const section =
      cit.type === "removed"
        ? sectionContaining(beforeParsed.sections, cit.before?.raw)
        : sectionContaining(afterParsed.sections, cit.after?.raw);
    events.push({
      eventType:
        cit.type === "added" ? "citation_added" : cit.type === "removed" ? "citation_removed" : "citation_replaced",
      fromRevisionId: before.revId,
      toRevisionId: after.revId,
      section,
      before: isBrief ? "" : (cit.before?.raw ?? ""),
      after: isBrief ? "" : (cit.after?.raw ?? ""),
      deterministicFacts: [
        { fact: "citation_changed", detail: `type=${cit.type}` },
        ...citationFacts(cit, before, after, getAnchors, isBrief),
        ...extraFacts,
      ],
      layer,
      timestamp: after.timestamp,
    });
  }

  for (const link of wikilinkChanges.added) {
    events.push({
      eventType: "wikilink_added",
      fromRevisionId: before.revId,
      toRevisionId: after.revId,
      section: "body",
      before: "",
      after: isBrief ? "" : link,
      deterministicFacts: [{ fact: "wikilink_added", detail: `target=${link}` }, ...extraFacts],
      layer: "observed",
      timestamp: after.timestamp,
    });
  }

  for (const link of wikilinkChanges.removed) {
    events.push({
      eventType: "wikilink_removed",
      fromRevisionId: before.revId,
      toRevisionId: after.revId,
      section: "body",
      before: isBrief ? "" : link,
      after: "",
      deterministicFacts: [{ fact: "wikilink_removed", detail: `target=${link}` }, ...extraFacts],
      layer: "observed",
      timestamp: after.timestamp,
    });
  }

  for (const cat of categoryChanges.added) {
    events.push({
      eventType: "category_added",
      fromRevisionId: before.revId,
      toRevisionId: after.revId,
      section: "",
      before: "",
      after: isBrief ? "" : cat,
      deterministicFacts: [{ fact: "category_added", detail: `category=${cat}` }, ...extraFacts],
      layer: "observed",
      timestamp: after.timestamp,
    });
  }

  for (const cat of categoryChanges.removed) {
    events.push({
      eventType: "category_removed",
      fromRevisionId: before.revId,
      toRevisionId: after.revId,
      section: "",
      before: isBrief ? "" : cat,
      after: "",
      deterministicFacts: [{ fact: "category_removed", detail: `category=${cat}` }, ...extraFacts],
      layer: "observed",
      timestamp: after.timestamp,
    });
  }

  for (const sc of sectionChanges) {
    if (sc.changeType === "unchanged") continue;
    events.push({
      eventType: "section_reorganized",
      fromRevisionId: before.revId,
      toRevisionId: after.revId,
      section: sc.section,
      before: isBrief ? "" : (sc.fromContent ?? ""),
      after: isBrief ? "" : (sc.toContent ?? ""),
      deterministicFacts: [
        {
          fact: "section_changed",
          detail: sc.fromSection ? `change=${sc.changeType} from=${sc.fromSection}` : `change=${sc.changeType}`,
        },
        ...extraFacts,
      ],
      layer: "observed",
      timestamp: after.timestamp,
    });
  }

  const leadChange = sectionChanges.find((sc) => sc.section === "(lead)" && sc.changeType === "modified");
  if (leadChange) {
    const fromLen = leadChange.fromContent?.length ?? 0;
    const toLen = leadChange.toContent?.length ?? 0;
    const contentMovedOut = fromLen > toLen && toLen < fromLen * 0.5;
    const contentMovedIn = toLen > fromLen && fromLen < toLen * 0.5;

    if (contentMovedOut) {
      const targetSection = sectionChanges.find(
        (sc) => sc.section !== "(lead)" && (sc.changeType === "added" || sc.changeType === "modified"),
      );
      if (targetSection) {
        events.push({
          eventType: "lead_demotion",
          fromRevisionId: before.revId,
          toRevisionId: after.revId,
          section: targetSection.section,
          before: isBrief ? "" : (leadChange.fromContent ?? ""),
          after: isBrief ? "" : (leadChange.toContent ?? ""),
          deterministicFacts: [
            { fact: "lead_content_moved", detail: `from=lead to=${targetSection.section}` },
            ...extraFacts,
          ],
          layer: "observed",
          timestamp: after.timestamp,
        });
      }
    } else if (contentMovedIn) {
      const sourceSection = sectionChanges.find(
        (sc) => sc.section !== "(lead)" && (sc.changeType === "removed" || sc.changeType === "modified"),
      );
      if (sourceSection) {
        events.push({
          eventType: "lead_promotion",
          fromRevisionId: before.revId,
          toRevisionId: after.revId,
          section: sourceSection.section,
          before: isBrief ? "" : (leadChange.fromContent ?? ""),
          after: isBrief ? "" : (leadChange.toContent ?? ""),
          deterministicFacts: [
            { fact: "lead_content_moved", detail: `from=${sourceSection.section} to=lead` },
            ...extraFacts,
          ],
          layer: "observed",
          timestamp: after.timestamp,
        });
      }
    }
  }

  return events;
}

/** Detect reverts, template changes, parameter changes, and protection log events. */
export function detectEditorialSignals(
  before: Revision,
  after: Revision,
  beforeParsed: ParsedContent,
  afterParsed: ParsedContent,
  isBrief: boolean,
  extraFacts: DeterministicFact[],
  protectionLogs: readonly ProtectionLogRecord[] = [],
  revertPatterns?: RegExp[],
  restoredRevisionId?: number,
): EvidenceEvent[] {
  const events: EvidenceEvent[] = [];

  const templateChanges = templateTracker.diffTemplates(beforeParsed.templates, afterParsed.templates);
  const isRevRevert = revertDetector.isRevert(after.comment, revertPatterns ? { patterns: revertPatterns } : undefined);

  for (const tpl of templateChanges) {
    if (tpl.type === "unchanged") continue;

    if (tpl.template.type === "protection") {
      events.push({
        eventType: "protection_changed",
        fromRevisionId: before.revId,
        toRevisionId: after.revId,
        section: "body",
        before: tpl.type === "removed" ? tpl.template.name : "",
        after: tpl.type === "added" ? tpl.template.name : "",
        deterministicFacts: [
          { fact: "protection_changed", detail: `name=${tpl.template.name} type=${tpl.type}` },
          ...extraFacts,
        ],
        layer: "policy_coded",
        timestamp: after.timestamp,
      });
      continue;
    }

    const policyDimension = templateTypeToPolicyDimension(tpl.template.type);
    const layer: EvidenceLayer = policyDimension ? "policy_coded" : "observed";
    events.push({
      eventType: tpl.type === "added" ? "template_added" : "template_removed",
      fromRevisionId: before.revId,
      toRevisionId: after.revId,
      section: "body",
      before: "",
      after: isBrief ? "" : tpl.template.name,
      deterministicFacts: [
        { fact: "template_changed", detail: `name=${tpl.template.name} type=${tpl.type}` },
        ...(policyDimension
          ? [
              {
                fact: "policy_signal",
                detail: `dimension=${policyDimension} signal=${tpl.template.name.toLowerCase().replace(/\s+/g, "_")}`,
              },
            ]
          : []),
        ...extraFacts,
      ],
      layer,
      timestamp: after.timestamp,
    });
  }

  const paramChangeEvents = buildParamChangeEvents(
    beforeParsed.templates,
    afterParsed.templates,
    before.revId,
    after.revId,
    after.timestamp,
  );
  events.push(...paramChangeEvents);

  // A revert is found by its edit summary, by its text being identical to an
  // earlier revision's (restoredRevisionId), or both; one event either way,
  // with a fact for each basis that held.
  if (isRevRevert || restoredRevisionId !== undefined) {
    const redactedComment = !isBrief || isRevRevert ? redactEditorIdentity(after.comment) : "";
    events.push({
      eventType: "revert_detected",
      fromRevisionId: before.revId,
      toRevisionId: after.revId,
      section: "",
      before: "",
      after: isBrief ? "" : redactedComment,
      deterministicFacts: [
        ...(isRevRevert ? [{ fact: "revert_detected", detail: redactedComment }] : []),
        ...(restoredRevisionId !== undefined
          ? [{ fact: "identity_revert", detail: `restores=${restoredRevisionId}` }]
          : []),
        { fact: "policy_signal", detail: "dimension=edit_warring signal=revert_detected" },
        ...extraFacts,
      ],
      layer: "policy_coded",
      timestamp: after.timestamp,
    });
  }

  if (protectionLogs.length > 0) {
    const fromTs = new Date(before.timestamp).getTime();
    const toTs = new Date(after.timestamp).getTime();
    for (let i = 0; i < protectionLogs.length; i++) {
      const log = protectionLogs[i];
      const ts = new Date(log.timestamp).getTime();
      if (ts <= fromTs || ts > toTs) continue;
      events.push({
        eventType: "protection_changed",
        fromRevisionId: before.revId,
        toRevisionId: after.revId,
        section: "",
        before: "",
        after: log.action,
        deterministicFacts: [
          { fact: "protection_log_event", detail: `action=${log.action} logId=${log.logId}` },
          ...(log.level ? [{ fact: "protection_level", detail: `level=${log.level}` }] : []),
          ...(log.reasonCategory ? [{ fact: "protection_reason", detail: `category=${log.reasonCategory}` }] : []),
          ...(log.comment ? [{ fact: "protection_summary", detail: redactEditorIdentity(log.comment) }] : []),
          ...extraFacts,
        ],
        layer: "policy_coded",
        timestamp: log.timestamp,
      });
    }
  }

  return events;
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

interface PreparedSentence {
  trimmed: string;
  norm: string;
  normHash: string;
  words: Set<string>;
  wordList: string[];
  exactKey: string;
}

const MAX_SENTENCE_POOL = 8192;

function prepareSentences(plain: string, pool?: Map<string, PreparedSentence>): PreparedSentence[] {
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
function diffSentences(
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

/**
 * Serializable state of a streaming revision-event run after a revision,
 * allowing a later run to resume from that revision without re-processing
 * earlier history.
 */
export interface RevisionStreamCheckpoint {
  /** Checkpoint format version. */
  version: 1;
  /** The last revision processed; the next revision is diffed against it. */
  lastRevision: Revision;
  /** SHA-1 hex hashes of normalized sentences seen so far, for `sentence_reintroduced` detection. */
  seenSentenceHashes: string[];
  /** Pairs of `[contentSha1Hex, latestRevId]` seen so far, for `identity_revert` detection. */
  contentHashes: Array<[string, number]>;
  /** Content SHA-1 hex of `lastRevision`, or undefined when its text was withheld. */
  lastContentHash?: string;
}

/**
 * Incremental, single-revision-at-a-time driver for the per-pair revision
 * event pipeline. Feeds revisions in chronological order and emits the same
 * events as `buildRevisionEvents`, holding only the previous revision and
 * compact identity/sentence history in memory.
 */
export interface RevisionEventStepper {
  /** Process the next chronological revision and return events for `(previous, revision)`. */
  step(revision: Revision): EvidenceEvent[];
  /** Export a JSON-serializable checkpoint at the current position, or null before any revision has been stepped. */
  checkpoint(): RevisionStreamCheckpoint | null;
}

/** Options for `createRevisionEventStepper` and `streamRevisionEvents`. */
export interface RevisionStreamOptions extends RevisionEventOptions {
  /** Resume from a checkpoint exported by an earlier stepper. */
  checkpoint?: RevisionStreamCheckpoint;
}

/**
 * Create an incremental revision-event stepper that processes one chronological
 * revision at a time in bounded memory. Passing a previously saved `checkpoint`
 * resumes seamlessly from that revision with byte-identical output to a full run.
 */
export function createRevisionEventStepper(options: RevisionStreamOptions = {}): RevisionEventStepper {
  const isBrief = options.depth === "brief";
  const isForensic = options.depth === "forensic";
  const similarityThreshold = options.similarityThreshold ?? 0.8;
  const protectionLogs = options.protectionLogs ?? [];
  const timedProtectionLogs =
    protectionLogs.length > 0
      ? protectionLogs.map((log) => ({ log, ts: new Date(log.timestamp).getTime() })).sort((a, b) => a.ts - b.ts)
      : [];

  const protectionLogsInRange = (fromTs: number, toTs: number): ProtectionLogRecord[] => {
    if (timedProtectionLogs.length === 0) return [];
    let lo = 0;
    let hi = timedProtectionLogs.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (timedProtectionLogs[mid].ts <= fromTs) lo = mid + 1;
      else hi = mid;
    }
    const matched: ProtectionLogRecord[] = [];
    for (let i = lo; i < timedProtectionLogs.length && timedProtectionLogs[i].ts <= toTs; i++) {
      matched.push(timedProtectionLogs[i].log);
    }
    return matched;
  };

  const cp = options.checkpoint;
  const allSeenSentences = new Set<string>(cp?.seenSentenceHashes ?? []);
  const latestWithContentHash = new Map<string, number>(cp?.contentHashes ?? []);
  let lastContentHash: string | undefined = cp?.lastContentHash;
  let previous: Revision | undefined = cp?.lastRevision;

  const strippedCache = new Map<number, StrippedWikitext>();
  const sentencesCache = new Map<number, PreparedSentence[]>();
  const sentencePool = new Map<string, PreparedSentence>();
  const parsedCache = new Map<number, ParsedContent>();
  const locatorCache = new Map<number, (plainText: string) => string>();
  const anchorCache = new Map<number, CitationAnchors>();

  const getStrippedPage = (rev: Revision): StrippedWikitext => {
    const cached = strippedCache.get(rev.revId);
    if (cached) return cached;
    const result = stripWikitextWithSections(rev.content);
    strippedCache.set(rev.revId, result);
    return result;
  };
  const getStripped = (rev: Revision): string => getStrippedPage(rev).text;
  const getPrepared = (rev: Revision): PreparedSentence[] => {
    const cached = sentencesCache.get(rev.revId);
    if (cached) return cached;
    const result = prepareSentences(getStripped(rev), sentencePool);
    sentencesCache.set(rev.revId, result);
    return result;
  };
  const getSectionOf = (rev: Revision) => {
    let locate = locatorCache.get(rev.revId);
    if (!locate) {
      locate = sectionLocator(getStrippedPage(rev));
      locatorCache.set(rev.revId, locate);
    }
    return locate;
  };
  const getAnchors = (rev: Revision): CitationAnchors => {
    const cached = anchorCache.get(rev.revId);
    if (cached) return cached;
    const result = extractCitationAnchors(rev.content);
    anchorCache.set(rev.revId, result);
    return result;
  };
  const getParsed = (rev: Revision): ParsedContent => {
    const cached = parsedCache.get(rev.revId);
    if (cached) return cached;
    const result = parseContent(rev.content);
    parsedCache.set(rev.revId, result);
    return result;
  };

  return {
    step(rev: Revision): EvidenceEvent[] {
      let restoredRevisionId: number | undefined;
      if (rev.contentAvailable === false) {
        lastContentHash = undefined;
      } else {
        const contentHash = createHash("sha1").update(rev.content).digest("hex");
        const earlier = latestWithContentHash.get(contentHash);
        if (earlier !== undefined && contentHash !== lastContentHash) {
          restoredRevisionId = earlier;
        }
        latestWithContentHash.set(contentHash, rev.revId);
        lastContentHash = contentHash;
      }

      if (!previous) {
        previous = rev;
        return [];
      }

      const before = previous;
      const after = rev;

      const pairExtraFacts = isForensic
        ? [
            { fact: "full_wikitext_before", detail: before.content },
            { fact: "full_wikitext_after", detail: after.content },
          ]
        : [];

      const beforeParsed = getParsed(before);
      const afterParsed = getParsed(after);

      const pairEvents: EvidenceEvent[] = [
        ...computeStructuralDiffs(
          before,
          after,
          beforeParsed,
          afterParsed,
          isBrief,
          pairExtraFacts,
          {
            renameDetection: options.sectionRename,
            similarityThreshold: options.similarityThreshold,
          },
          getAnchors,
        ),
        ...detectEditorialSignals(
          before,
          after,
          beforeParsed,
          afterParsed,
          isBrief,
          pairExtraFacts,
          timedProtectionLogs.length > 0
            ? protectionLogsInRange(new Date(before.timestamp).getTime(), new Date(after.timestamp).getTime())
            : protectionLogs,
          options.revertPatterns,
          restoredRevisionId,
        ),
        ...diffSentences(
          before,
          after,
          getStripped,
          getPrepared,
          getSectionOf,
          allSeenSentences,
          similarityThreshold,
          isBrief,
          pairExtraFacts,
        ),
      ];

      if (before.revId !== after.revId) {
        strippedCache.delete(before.revId);
        sentencesCache.delete(before.revId);
        locatorCache.delete(before.revId);
        parsedCache.delete(before.revId);
        anchorCache.delete(before.revId);
      }

      previous = after;
      return pairEvents;
    },

    checkpoint(): RevisionStreamCheckpoint | null {
      if (!previous) return null;
      return {
        version: 1,
        lastRevision: previous,
        seenSentenceHashes: [...allSeenSentences],
        contentHashes: [...latestWithContentHash.entries()],
        ...(lastContentHash !== undefined ? { lastContentHash } : {}),
      };
    },
  };
}

/**
 * Stream events from a chronological `AsyncIterable` or `Iterable` of revisions,
 * yielding each event as soon as its revision pair is processed without
 * buffering the full revision history in memory.
 */
export async function* streamRevisionEvents(
  revisions: AsyncIterable<Revision> | Iterable<Revision>,
  options: RevisionStreamOptions = {},
): AsyncGenerator<EvidenceEvent> {
  const stepper = createRevisionEventStepper(options);
  for await (const rev of revisions) {
    for (const event of stepper.step(rev)) {
      yield event;
    }
  }
}

/**
 * The events between each consecutive pair of revisions: structural diffs,
 * editorial signals and sentence diffs, the per-pair pipeline `refract analyze`
 * runs. Revisions are ordered by timestamp first; the input is not modified.
 * No network or filesystem access, so it runs wherever the revisions are.
 *
 * The events carry no schemaVersion, enrichment fields or eventId yet: pass
 * them, with any others from the same page, through annotateEvents, and use
 * createEventIdentity from @refract-org/evidence-graph for an id.
 */
export function buildRevisionEvents(
  revisions: readonly Revision[],
  options: RevisionEventOptions = {},
): EvidenceEvent[] {
  const sortedRevs = [...revisions].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  const stepper = createRevisionEventStepper(options);
  const events: EvidenceEvent[] = [];
  for (let i = 0; i < sortedRevs.length; i++) {
    events.push(...stepper.step(sortedRevs[i]));
  }
  return events;
}

/**
 * Build a deterministic, run-scoped pseudonymous actor map (`Actor_1`, `Actor_2`, ...)
 * ordered by first chronological appearance in the revision list. Raw usernames
 * never appear in the output map's values and cannot be correlated across independent runs.
 */
export function buildActorSessionPseudonyms(revisions: readonly Revision[]): Map<string, string> {
  const sorted = [...revisions].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  const pseudonyms = new Map<string, string>();
  let nextIndex = 1;
  for (const rev of sorted) {
    if (rev.user && !pseudonyms.has(rev.user)) {
      pseudonyms.set(rev.user, `Actor_${nextIndex++}`);
    }
  }
  return pseudonyms;
}

/** A revision's account class and age, as actorCohort carries them. */
function accountFacts(rev: Revision): Pick<ActorCohortSummary, "actorClass" | "accountAge"> {
  return {
    ...(rev.actorClass ? { actorClass: rev.actorClass } : {}),
    ...(rev.accountAge ? { accountAge: rev.accountAge } : {}),
  };
}

/**
 * Attach privacy-preserving `actorCohort` metadata to events when the input revisions
 * carry editor identifiers (`Revision.user`). Never modifies `deterministicFacts` or `eventId`.
 * Where a revision carries `actorClass` and `accountAge`, the target revision's are
 * attached too, and a revert's prior revision's as `revertedActorClass` and
 * `revertedAccountAge`; cluster events carry neither. No name is attached.
 */
export function annotateActorCohorts(events: EvidenceEvent[], revisions: readonly Revision[]): EvidenceEvent[] {
  const withTs = revisions.map((rev) => ({ rev, ts: new Date(rev.timestamp).getTime() }));
  withTs.sort((a, b) => a.ts - b.ts);

  const pseudonyms = new Map<string, string>();
  let nextIndex = 1;
  const byRevId = new Map<number, { rev: Revision; ts: number }>();
  for (let i = 0; i < withTs.length; i++) {
    const entry = withTs[i];
    byRevId.set(entry.rev.revId, entry);
    if (entry.rev.user && !pseudonyms.has(entry.rev.user)) {
      pseudonyms.set(entry.rev.user, `Actor_${nextIndex++}`);
    }
  }
  if (pseudonyms.size === 0) return events;

  for (const event of events) {
    const toEntry = byRevId.get(event.toRevisionId);
    const fromEntry = byRevId.get(event.fromRevisionId);
    const toRev = toEntry?.rev;
    const fromRev = fromEntry?.rev;
    const actorPseudonym = toRev?.user ? pseudonyms.get(toRev.user) : undefined;
    const fromPseudonym = fromRev?.user ? pseudonyms.get(fromRev.user) : undefined;

    if (event.eventType === "edit_cluster_detected") {
      const fromTime = fromEntry ? fromEntry.ts : -1;
      const toTime = toEntry ? toEntry.ts : -1;
      const clusterActors = new Set<string>();
      // Binary search for first revision with ts >= fromTime
      let lo = 0;
      let hi = withTs.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (withTs[mid].ts < fromTime) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo; i < withTs.length && withTs[i].ts <= toTime; i++) {
        const user = withTs[i].rev.user;
        if (user) {
          const p = pseudonyms.get(user);
          if (p) clusterActors.add(p);
        }
      }
      if (clusterActors.size > 0) {
        event.actorCohort = {
          ...(actorPseudonym ? { actorPseudonym } : {}),
          distinctActors: clusterActors.size,
          singleActor: clusterActors.size === 1,
        };
      }
      continue;
    }

    if (event.eventType === "revert_detected" && (actorPseudonym || fromPseudonym)) {
      const distinct = new Set([actorPseudonym, fromPseudonym].filter(Boolean));
      event.actorCohort = {
        ...(actorPseudonym ? { actorPseudonym } : {}),
        ...(fromPseudonym ? { revertedActorPseudonym: fromPseudonym } : {}),
        distinctActors: distinct.size,
        singleActor: distinct.size === 1 && actorPseudonym !== undefined && actorPseudonym === fromPseudonym,
        ...(toRev?.user ? accountFacts(toRev) : {}),
        ...(fromRev?.user
          ? {
              ...(fromRev.actorClass ? { revertedActorClass: fromRev.actorClass } : {}),
              ...(fromRev.accountAge ? { revertedAccountAge: fromRev.accountAge } : {}),
            }
          : {}),
      };
      continue;
    }

    if (actorPseudonym && toRev) {
      event.actorCohort = {
        actorPseudonym,
        distinctActors: 1,
        singleActor: true,
        ...accountFacts(toRev),
      };
    }
  }

  return events;
}

/**
 * Stamp each event with the current event schema version and the semantic
 * fields `refract analyze` adds to its output: editMagnitude, contentChange,
 * keyTerms, certaintyProfile, directionSignal and quantitativeFindings.
 * When `revisions` with `user` fields are supplied, also attaches run-scoped
 * privacy-preserving `actorCohort` pseudonyms.
 * Modifies the events in place and returns the same array.
 */
export function annotateEvents(events: EvidenceEvent[], revisions?: readonly Revision[]): EvidenceEvent[] {
  for (const event of events) {
    (event as unknown as Record<string, unknown>).schemaVersion = EVENT_SCHEMA_VERSION;
    const before = event.before || "";
    const after = event.after || "";
    const text = after || before;
    event.editMagnitude = computeEditMagnitude(before.length, after.length);
    event.contentChange = computeContentChange(event.eventType, before, after);
    event.keyTerms = extractKeyTerms(text);
    const beforeProfile = computeCertaintyProfile(before);
    const afterProfile = computeCertaintyProfile(after);
    event.certaintyProfile = after ? afterProfile : beforeProfile;
    event.directionSignal = computeDirectionSignal(beforeProfile, afterProfile);
    event.quantitativeFindings = extractQuantitativeFindings(text);
  }

  if (revisions && revisions.length > 0) {
    annotateActorCohorts(events, revisions);
  }

  return events;
}
