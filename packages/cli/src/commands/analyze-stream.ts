import {
  annotateEvents,
  buildPageMoveEvents,
  buildRevisionHiddenEvents,
  createActorCohortAnnotator,
  createRevisionEventStepper,
  detectEditClusters,
  detectTalkActivitySpikes,
  diffTalkThreads,
  mergePageMoves,
  pageMovesFromEditSummaries,
  parseTalkThreads,
  type RevisionEventDepth,
  type RevisionEventStepper,
  type TalkThread,
  windowPageMoves,
} from "@refract-org/analyzers";
import type { AnalyzerConfig, EvidenceEvent, Revision, SourceAttribution } from "@refract-org/evidence-graph";
import type { AuthConfig, RevisionMetadata } from "@refract-org/ingestion";
import { emitRunEvent, MediaWikiClient } from "@refract-org/ingestion";
import { attributionFor } from "../attribution.js";
import { contiguousRevisionGroups, describeCoverage, formatCoverage, type HistoryCoverage } from "../coverage.js";
import { spinner } from "../render.js";
import { annotateRevisionAccountClasses, correlateTalkPages, fetchVisibilityLog } from "./analyze-helpers.js";

export interface AnalyzeStreamOptions {
  pageTitle: string;
  depth: string;
  apiUrl?: string;
  auth?: AuthConfig;
  config?: AnalyzerConfig;
  onEvent: (event: EvidenceEvent, attribution?: SourceAttribution) => void;
}

export interface AnalyzeStreamResult {
  events: EvidenceEvent[];
  revisions: Revision[];
  coverage: HistoryCoverage;
  attribution?: SourceAttribution;
}

/** A metadata shell for a revision whose content will be streamed later. */
function metadataRevision(metadata: RevisionMetadata): Revision {
  const textHidden = metadata.hidden?.includes("text") ?? false;
  return {
    revId: metadata.revId,
    ...(metadata.parentId !== undefined ? { parentId: metadata.parentId } : {}),
    contentAvailable: !textHidden,
    ...(metadata.hidden ? { hidden: metadata.hidden } : {}),
    pageId: metadata.pageId,
    pageTitle: metadata.pageTitle,
    timestamp: metadata.timestamp,
    ...(metadata.user !== undefined ? { user: metadata.user } : {}),
    comment: metadata.comment,
    content: "",
    size: metadata.size,
    minor: metadata.minor,
    ...(metadata.actorClass ? { actorClass: metadata.actorClass } : {}),
  };
}

/**
 * Full-history analysis that reads lightweight revision metadata first and then
 * streams wikitext through the revision stepper. Events are annotated and passed
 * to `onEvent` in the same order as the buffered `runAnalyze`, while only one
 * revision pair's text is held at a time. Returns metadata revisions (with
 * empty content), not full wikitext.
 */
export async function runAnalyzeStreaming(options: AnalyzeStreamOptions): Promise<AnalyzeStreamResult> {
  const { pageTitle, depth, apiUrl, auth, config, onEvent } = options;
  const client = new MediaWikiClient(apiUrl ? { apiUrl, auth } : auth ? { auth } : undefined);
  const progress = spinner();
  progress.start(`Reading "${pageTitle}" (${depth})...`);

  let metadata: RevisionMetadata[];
  try {
    metadata = await client.fetchRevisionMetadata(pageTitle, { direction: "newer" });
    progress.land();
  } catch (err) {
    progress.stop();
    throw err;
  }

  const sortedMeta = metadata
    .map((m) => ({ m, ts: new Date(m.timestamp).getTime() }))
    .sort((a, b) => a.ts - b.ts)
    .map(({ m }) => metadataRevision(m));
  const coverage = describeCoverage(sortedMeta, {
    fromRevisionId: undefined,
    toRevisionId: undefined,
    since: undefined,
    limit: undefined,
  });
  console.error(formatCoverage(coverage));

  const attribution = attributionFor(sortedMeta[0]?.pageTitle ?? pageTitle, apiUrl);
  const accountClasses = annotateRevisionAccountClasses(client, sortedMeta);
  const hasMultiple = sortedMeta.length >= 2;

  // Independent metadata requests overlap; visibility and account-class failures
  // are tolerated by their helpers, while moves, protections and talk errors
  // surface before any event is written.
  const visibilityPromise = fetchVisibilityLog(client, pageTitle);
  const movesPromise = hasMultiple ? client.fetchPageMoves(pageTitle) : Promise.resolve([]);
  const protectionPromise = hasMultiple ? client.fetchProtectionLogs(pageTitle) : Promise.resolve([]);
  const talkPromise = hasMultiple
    ? client
        .fetchTalkRevisions(pageTitle, {
          direction: "older",
          start: new Date(sortedMeta[sortedMeta.length - 1].timestamp),
          limit: 10,
        })
        .then((revs) => [...revs].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()))
    : Promise.resolve([]);

  const [visibilityLog, pageMoves, protectionLogs, talkRevs, annotatedMeta] = await Promise.all([
    visibilityPromise,
    movesPromise,
    protectionPromise,
    talkPromise,
    accountClasses,
  ]);
  const revisions = annotatedMeta;
  const byRevId = new Map(revisions.map((revision) => [revision.revId, revision]));
  const annotateCohorts = createActorCohortAnnotator(revisions);
  const emit = (batch: EvidenceEvent[]): void => {
    if (batch.length === 0) return;
    annotateEvents(batch);
    annotateCohorts(batch);
    for (const event of batch) onEvent(event, attribution);
  };

  const eventDepth: RevisionEventDepth = depth === "brief" || depth === "forensic" ? depth : "detailed";

  // Page moves precede structural events in the buffered order; they come from
  // the metadata snapshot and the move log, so emit them before content streams.
  if (revisions.length >= 2) {
    const allMoves = mergePageMoves(pageMoves, pageMovesFromEditSummaries(revisions));
    emit(
      buildPageMoveEvents(windowPageMoves(allMoves, revisions[0].timestamp, revisions[revisions.length - 1].timestamp)),
    );
  }

  // Stream wikitext in chronological order and contiguous-parent groups matching
  // contiguousRevisionGroups, bounded to the metadata snapshot so revisions added
  // during the run are not mixed in. Also refresh the metadata shells' content
  // flags so later cluster grouping sees what the content query reported.
  if (revisions.length === 0) {
    emitRunEvent({ type: "revisions", page: pageTitle, fetched: 0, total: 0, more: false });
  } else {
    const stepperOptions = {
      depth: eventDepth,
      similarityThreshold: config?.section?.similarityThreshold ?? 0.8,
      protectionLogs,
      revertPatterns: config?.revert?.patterns,
      sectionRename: config?.section?.renameDetection,
    };
    let stepper: RevisionEventStepper | undefined;
    let previousId: number | undefined;
    for await (const revision of client.streamRevisions(pageTitle, {
      direction: "newer",
      startRevId: revisions[0].revId,
      endRevId: revisions[revisions.length - 1].revId,
    })) {
      const shell = byRevId.get(revision.revId);
      if (shell) {
        shell.contentAvailable = revision.contentAvailable;
        if (revision.hidden) shell.hidden = revision.hidden;
      }
      if (revision.parentId !== undefined && revision.parentId !== previousId) stepper = undefined;
      previousId = revision.revId;
      if (revision.contentAvailable === false) {
        stepper = undefined;
        continue;
      }
      if (!stepper) stepper = createRevisionEventStepper(stepperOptions);
      emit(stepper.step(revision));
    }
  }

  if (revisions.length < 2) {
    emit(buildRevisionHiddenEvents(revisions, visibilityLog, { loggedSince: undefined }));
    return { events: [], revisions, coverage, attribution };
  }

  // Clusters, talk threads, spikes, correlation and hidings follow structural
  // events; all are computed from metadata and the talk/visibility reads.
  for (const group of contiguousRevisionGroups(revisions)) emit(detectEditClusters(group, config?.editCluster));

  const spanStart = new Date(revisions[0].timestamp).getTime();
  const parsedTalkCache = new Map<number, TalkThread[]>();
  const getTalkThreads = (rev: Revision): TalkThread[] => {
    let parsed = parsedTalkCache.get(rev.revId);
    if (!parsed) {
      parsed = parseTalkThreads(rev.content, config?.talkParser);
      parsedTalkCache.set(rev.revId, parsed);
    }
    return parsed;
  };
  for (let i = 1; i < talkRevs.length; i++) {
    const earlier = talkRevs[i - 1];
    const later = talkRevs[i];
    if (new Date(later.timestamp).getTime() < spanStart) continue;
    if (earlier.contentAvailable === false || later.contentAvailable === false) continue;
    const changes = diffTalkThreads(getTalkThreads(earlier), getTalkThreads(later));
    for (const change of changes) {
      if (change.type === "unchanged") continue;
      const eventType =
        change.type === "opened"
          ? "talk_thread_opened"
          : change.type === "archived"
            ? "talk_thread_archived"
            : "talk_reply_added";
      emit([
        {
          eventType: eventType as EvidenceEvent["eventType"],
          fromRevisionId: earlier.revId,
          toRevisionId: later.revId,
          section: change.thread.heading || "(unknown)",
          before: "",
          after: change.thread.heading,
          deterministicFacts: [
            {
              fact: `talk_thread_${change.type}`,
              detail: `heading="${change.thread.heading}" participants=${change.thread.participants.length} replies=${change.thread.replies.length} resolved=${change.thread.isResolved}`,
            },
          ],
          layer: "observed",
          timestamp: later.timestamp,
        },
      ]);
    }
    if (earlier.revId !== later.revId) parsedTalkCache.delete(earlier.revId);
  }

  emit(
    detectTalkActivitySpikes(talkRevs, revisions, config?.talkSpike, revisions[revisions.length - 1].timestamp).spikes,
  );
  emit(correlateTalkPages(revisions, talkRevs, config?.talkCorrelation));
  emit(buildRevisionHiddenEvents(revisions, visibilityLog, { loggedSince: undefined }));

  return { events: [], revisions, coverage, attribution };
}
