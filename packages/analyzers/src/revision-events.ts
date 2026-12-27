import { createHash } from "node:crypto";
import type { EvidenceEvent, Revision } from "@refract-org/evidence-graph";
import { type CitationAnchors, extractCitationAnchors } from "./citation-tracker.js";
import { detectEditorialSignals } from "./editorial-signals.js";
import type { ProtectionLogRecord } from "./protection-tracker.js";
import { diffSentences, type PreparedSentence, prepareSentences } from "./sentence-diff.js";
import { computeStructuralDiffs, type ParsedContent, parseContent } from "./structural-diffs.js";
import { type StrippedWikitext, sectionLocator, stripWikitextWithSections } from "./wikitext-parser.js";

// Moved to files of their own, and still exported here for code that imports this file by path.
export { detectEditorialSignals } from "./editorial-signals.js";
export { annotateActorCohorts, annotateEvents, buildActorSessionPseudonyms } from "./event-annotations.js";
export { wordOverlapRatio } from "./sentence-diff.js";
export { computeStructuralDiffs, type ParsedContent, parseContent } from "./structural-diffs.js";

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
    const result = extractCitationAnchors(rev.content, { strippedProse: getStripped(rev) });
    anchorCache.set(rev.revId, result);
    return result;
  };
  const getParsed = (rev: Revision): ParsedContent => {
    const cached = parsedCache.get(rev.revId);
    if (cached) return cached;
    // Section byte offsets are not read by the diffs; skipping them avoids a
    // full UTF-8 encode of every revision.
    const result = parseContent(rev.content, { byteOffsets: false });
    parsedCache.set(rev.revId, result);
    return result;
  };

  return {
    step(rev: Revision): EvidenceEvent[] {
      let restoredRevisionId: number | undefined;
      if (rev.contentAvailable === false) {
        lastContentHash = undefined;
      } else {
        // codeql[js/weak-cryptographic-algorithm] SHA-1 is a content identity hash, not a security primitive.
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
