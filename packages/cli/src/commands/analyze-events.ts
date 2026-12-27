import {
  buildPageMoveEvents,
  buildTalkThreadEvents,
  mergePageMoves,
  type PageMoveRecord,
  type ProtectionLogRecord,
  pageMovesFromEditSummaries,
  type RevisionEventDepth,
  type RevisionEventOptions,
  windowPageMoves,
} from "@refract-org/analyzers";
import type { AnalyzerConfig, EvidenceEvent, Revision } from "@refract-org/evidence-graph";

/** Any --depth value other than brief or forensic has always run as detailed. */
export function eventDepthFrom(depth: string): RevisionEventDepth {
  return depth === "brief" || depth === "forensic" ? depth : "detailed";
}

/** Options shared by the buffered and streaming revision-event steppers. */
export function stepperOptions(
  eventDepth: RevisionEventDepth,
  config: AnalyzerConfig | undefined,
  protectionLogs: readonly ProtectionLogRecord[],
): RevisionEventOptions {
  return {
    depth: eventDepth,
    similarityThreshold: config?.section?.similarityThreshold ?? 0.8,
    protectionLogs,
    revertPatterns: config?.revert?.patterns,
    sectionRename: config?.section?.renameDetection,
  };
}

/** Page-move events from the move log and the analyzed revisions' edit summaries. */
export function buildPageMoveEventsFor(
  pageMoves: readonly PageMoveRecord[],
  revisions: readonly Revision[],
): EvidenceEvent[] {
  if (revisions.length < 2) return [];
  const allMoves = mergePageMoves(pageMoves, pageMovesFromEditSummaries([...revisions]));
  return buildPageMoveEvents(
    windowPageMoves(allMoves, revisions[0].timestamp, revisions[revisions.length - 1].timestamp),
  );
}

/** Talk-thread events for talk edits made within the analyzed span. */
export function buildTalkThreadEventsFor(
  talkRevs: readonly Revision[],
  spanStart: number,
  config: AnalyzerConfig | undefined,
): EvidenceEvent[] {
  const events: EvidenceEvent[] = [];
  for (let i = 1; i < talkRevs.length; i++) {
    const earlier = talkRevs[i - 1];
    const later = talkRevs[i];
    if (new Date(later.timestamp).getTime() < spanStart) continue;
    if (earlier.contentAvailable === false || later.contentAvailable === false) continue;
    events.push(
      ...buildTalkThreadEvents(
        earlier.content,
        later.content,
        earlier.revId,
        later.revId,
        later.timestamp,
        config?.talkParser,
      ),
    );
  }
  return events;
}
