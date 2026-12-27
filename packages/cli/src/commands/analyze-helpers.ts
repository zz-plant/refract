import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { annotateEvents, correlateTalkRevisions, diffObservations } from "@refract-org/analyzers";
import type { AnalyzerConfig, EvidenceEvent, Revision, SourceAttribution } from "@refract-org/evidence-graph";
import type { AuthConfig, RevisionOptions, VisibilityLogEvent } from "@refract-org/ingestion";
import { emitRunEvent, MediaWikiApiError, MediaWikiClient } from "@refract-org/ingestion";
import { accountClassesEnabled } from "../account-classes.js";
import { withAttribution } from "../attribution.js";
import type { HistoryCoverage } from "../coverage.js";
import { describeCoverage, formatCoverage } from "../coverage.js";
import { plural } from "../plural.js";
import { spinner } from "../render.js";
import { forgetRevisions, loadCachedRevisions, saveRevisions } from "./cache.js";
import { recheckStored } from "./recheck-stored.js";
import { type RevisionSourceSpec, readRevisionsFromSource } from "./revision-source.js";

export interface FetchResult {
  client: MediaWikiClient;
  revisions: Revision[];
  coverage: HistoryCoverage;
}

/** Create a MediaWikiClient and fetch revisions with delta-update caching. */
export async function fetchRevisionsWithCache(
  pageTitle: string,
  depth: string,
  fromRevId: number | undefined,
  toRevId: number | undefined,
  fromTimestamp: string | undefined,
  useCache: boolean,
  apiUrl: string | undefined,
  cacheDir: string | undefined,
  auth: AuthConfig | undefined,
  briefRevisionLimit?: number,
  source?: RevisionSourceSpec,
): Promise<FetchResult> {
  for (const id of [fromRevId, toRevId]) {
    if (id !== undefined && (!Number.isSafeInteger(id) || id < 1))
      throw new Error("Start and end revisions must be revision IDs, such as 71593043.");
  }
  if (fromRevId !== undefined && toRevId !== undefined && fromRevId > toRevId)
    throw new Error("The start revision can't be later than the end revision.");
  if (fromTimestamp && !Number.isFinite(new Date(fromTimestamp).getTime()))
    throw new Error("--since takes a date or time in ISO 8601, such as 2024-01-15 or 2024-01-15T12:00:00Z.");
  if (briefRevisionLimit !== undefined && (!Number.isSafeInteger(briefRevisionLimit) || briefRevisionLimit < 1))
    throw new Error("--brief-limit must be a whole number, 1 or more.");
  const client = new MediaWikiClient(apiUrl ? { apiUrl, auth } : auth ? { auth } : undefined);
  const progress = spinner();
  progress.start(`Reading "${pageTitle}" (${depth})...`);

  let revisions: Revision[] = [];

  const options: RevisionOptions = { direction: "newer" };
  if (fromTimestamp) options.start = new Date(fromTimestamp);
  else if (fromRevId) options.startRevId = fromRevId;
  if (toRevId) options.endRevId = toRevId;
  if (depth === "brief" && !fromTimestamp && !fromRevId && !toRevId) {
    options.direction = "older";
    options.limit = briefRevisionLimit ?? 20;
  }
  const request = { fromRevisionId: fromRevId, toRevisionId: toRevId, since: fromTimestamp, limit: options.limit };
  try {
    // A fixed, continuous range can be reused. Open ranges always check the source.
    // A dump or an archive is read directly; the cache holds only API revisions.
    if (!source && useCache && !apiUrl && fromRevId && toRevId && !fromTimestamp) {
      const cached = (await loadCachedRevisions(pageTitle, 500, cacheDir))
        .filter((r) => r.revId >= fromRevId && r.revId <= toRevId)
        .sort((a, b) => a.revId - b.revId);
      if (describeCoverage(cached, request).status === "complete") {
        // The text is reused only as far as the wiki still shows it: a revision can be hidden after it was cached.
        const recheck = await recheckStored(client, pageTitle, cached);
        if (recheck.changed) {
          await saveRevisions(recheck.revisions, cacheDir);
          await forgetRevisions(recheck.goneRevisionIds, cacheDir);
        }
        if (recheck.current) revisions = recheck.revisions;
      }
      emitRunEvent(
        revisions.length > 0
          ? { type: "cache_hit", page: pageTitle, revisions: revisions.length }
          : { type: "cache_miss", page: pageTitle },
      );
    }
    if (source) {
      revisions = await readRevisionsFromSource(
        source,
        pageTitle,
        {
          fromRevId,
          toRevId,
          since: fromTimestamp,
          limit: options.limit,
          newest: options.direction === "older",
        },
        apiUrl,
      );
    } else if (!revisions.length) {
      revisions = await client.fetchRevisions(pageTitle, options);
      if (useCache && !apiUrl && revisions.length) await saveRevisions(revisions, cacheDir);
    }
    progress.land();
  } catch (err) {
    progress.stop();
    throw err;
  }
  const withTs = revisions.map((r) => ({ r, ts: new Date(r.timestamp).getTime() }));
  withTs.sort((a, b) => a.ts - b.ts);
  const sorted = withTs.map((x) => x.r);
  const coverage = describeCoverage(sorted, request);
  console.error(formatCoverage(coverage));
  return { client, revisions: sorted, coverage };
}

/**
 * The kind of account behind each revision and its age at the edit, from one
 * list=users request per 50 accounts; never a name. It reaches events only as
 * actorCohort metadata, so their IDs do not depend on it, and without it the
 * analysis stands: the events carry what the revisions' own flags said.
 */
export async function annotateRevisionAccountClasses(
  client: Pick<MediaWikiClient, "annotateAccountClasses">,
  revisions: Revision[],
): Promise<Revision[]> {
  if (revisions.length === 0 || !accountClassesEnabled()) return revisions;
  try {
    return await client.annotateAccountClasses(revisions);
  } catch (err) {
    console.error(
      `Couldn't look up account types, so the events go without them: ${err instanceof Error ? err.message : String(err)}`,
    );
    return revisions;
  }
}

/**
 * The page's public log of hidden revisions. A wiki that does not offer the log leaves its hidings
 * without a date or reason, which their events say, rather than ending the run.
 */
export async function fetchVisibilityLog(
  client: Pick<MediaWikiClient, "fetchVisibilityLogs">,
  pageTitle: string,
): Promise<VisibilityLogEvent[]> {
  try {
    return await client.fetchVisibilityLogs(pageTitle);
  } catch (err) {
    if (!(err instanceof MediaWikiApiError)) throw err;
    console.error(`Couldn't read the log of hidden revisions: ${err.message}`);
    return [];
  }
}

/** Correlate talk page revisions with article revisions. */
export function correlateTalkPages(
  sortedRevs: Revision[],
  talkRevs: Revision[],
  options?: AnalyzerConfig["talkCorrelation"],
): EvidenceEvent[] {
  if (talkRevs.length === 0) return [];

  const talkEvents = correlateTalkRevisions(sortedRevs, talkRevs, options);
  if (talkEvents.length > 0) {
    console.error(`Found talk page edits near ${plural(talkEvents.length, "article edit")}.`);
  }
  return talkEvents;
}

/**
 * Reads JSON an earlier run wrote. A missing file is the first run, not an
 * error, so it returns undefined silently; anything else it could not read or
 * parse is reported in one line, path and reason, and also returns undefined.
 */
export function readPriorJson<T>(file: string, failure: string): T | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf-8")) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      console.error(`refract: ${failure} ${file}: ${err instanceof Error ? err.message : String(err)}`);
    }
    return undefined;
  }
}

/**
 * Observation diffing, schema version stamping, and semantic enrichment.
 * `recordObservation: false` is for a caller that keeps its own observation
 * state, as cron does: the delta is neither printed nor written.
 */
export function finalizeEvents(
  pageTitle: string,
  events: EvidenceEvent[],
  sortedRevs: Revision[],
  fromTimestamp: string | undefined,
  cacheDir: string | undefined,
  recordObservation = true,
  attribution?: SourceAttribution,
): EvidenceEvent[] {
  if (fromTimestamp && recordObservation) {
    const obsDir = cacheDir ?? join(homedir(), ".wikihistory", "observations");
    if (!existsSync(obsDir)) mkdirSync(obsDir, { recursive: true });
    const obsFile = join(obsDir, `${pageTitle.replace(/[^a-zA-Z0-9_-]/g, "_")}.json`);

    const priorEvents =
      readPriorJson<EvidenceEvent[]>(obsFile, "analyze: couldn't read the last run's results in") ?? [];

    const obsDiff = diffObservations(priorEvents, events);
    if (priorEvents.length > 0) {
      console.error(`\n── Since the last run ──`);
      console.error(`  New events:     ${obsDiff.new.length}`);
      console.error(`  No longer seen: ${obsDiff.resolved.length}`);
      console.error(`  Unchanged:      ${obsDiff.unchanged.length}`);
    } else {
      console.error(`First run for this page, so there's nothing to compare it with yet.`);
    }

    writeFileSync(
      obsFile,
      JSON.stringify(
        events.map((e) => withAttribution(e, attribution)),
        null,
        2,
      ),
      "utf-8",
    );
  }

  return annotateEvents(events, sortedRevs);
}
