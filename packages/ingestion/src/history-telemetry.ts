import type { ProtectionLogEvent } from "./index.js";
import { findRevertedStates } from "./reverted-states.js";
import type { RevisionMetadata } from "./revision-metadata.js";

export interface MonthlyVelocityBucket {
  month: string;
  revisions: number;
  summaryReverts: number;
  sha1IdentityReverts: number;
  distinctActors: number;
  netBytesDelta: number;
  maxAbsByteDelta: number;
}

export interface FullHistoryTelemetry {
  pageTitle: string;
  totalRevisions: number;
  fromRevId?: number;
  toRevId?: number;
  fromTimestamp?: string;
  toTimestamp?: string;
  distinctActors: number;
  summaryReverts: number;
  sha1IdentityReverts: number;
  topRevertPairs: Array<[string, number]>;
  topActorsByRevisions: Array<[string, number]>;
  monthlyVelocity: MonthlyVelocityBucket[];
}

export const SUMMARY_REVERT_REGEX =
  /\b(?:revert(?:ed|ing)?|undid\s+revision|rvv?|rollback)\b|(?:استرجاع|رجوع|إلغاء\s+تعديل|استعادة\s+النسخة)/i;

/**
 * Compute 100%-coverage telemetry across an arbitrarily large metadata history
 * (thousands of revisions over multiple years) using timestamps, sizes, edit
 * summaries, precomputed SHA-1 content hashes, and run-scoped actor pseudonyms.
 */
export function computeFullHistoryTelemetry(metadata: readonly RevisionMetadata[]): FullHistoryTelemetry {
  const sorted = [...metadata].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  const pageTitle = sorted[0]?.pageTitle ?? "";

  const pseudonyms = new Map<string, string>();
  let nextActorIdx = 1;
  for (const m of sorted) {
    if (m.user && !pseudonyms.has(m.user)) {
      pseudonyms.set(m.user, `Actor_${nextActorIdx++}`);
    }
  }

  const actorRevCounts = new Map<string, number>();
  const revertPairs = new Map<string, number>();
  const sha1FirstRev = new Map<string, RevisionMetadata>();
  const monthlyMap = new Map<
    string,
    {
      revisions: number;
      summaryReverts: number;
      sha1IdentityReverts: number;
      actors: Set<string>;
      netBytesDelta: number;
      maxAbsByteDelta: number;
    }
  >();

  let summaryReverts = 0;
  let sha1IdentityReverts = 0;

  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    const prev = i > 0 ? sorted[i - 1] : undefined;
    const month = cur.timestamp.slice(0, 7);
    let bucket = monthlyMap.get(month);
    if (!bucket) {
      bucket = {
        revisions: 0,
        summaryReverts: 0,
        sha1IdentityReverts: 0,
        actors: new Set<string>(),
        netBytesDelta: 0,
        maxAbsByteDelta: 0,
      };
      monthlyMap.set(month, bucket);
    }

    bucket.revisions++;
    const curPseudo = cur.user ? pseudonyms.get(cur.user) : undefined;
    if (curPseudo) {
      bucket.actors.add(curPseudo);
      actorRevCounts.set(curPseudo, (actorRevCounts.get(curPseudo) ?? 0) + 1);
    }

    if (prev) {
      const delta = cur.size - prev.size;
      bucket.netBytesDelta += delta;
      const absDelta = Math.abs(delta);
      if (absDelta > bucket.maxAbsByteDelta) {
        bucket.maxAbsByteDelta = absDelta;
      }
    }

    const isSummaryRevert = SUMMARY_REVERT_REGEX.test(cur.comment);
    let isSha1Revert = false;
    if (cur.sha1) {
      const matchedEarlier = sha1FirstRev.get(cur.sha1);
      if (matchedEarlier && (!prev || prev.sha1 !== cur.sha1)) {
        isSha1Revert = true;
      } else if (!matchedEarlier) {
        sha1FirstRev.set(cur.sha1, cur);
      }
    }

    if (isSummaryRevert) {
      summaryReverts++;
      bucket.summaryReverts++;
    }
    if (isSha1Revert) {
      sha1IdentityReverts++;
      bucket.sha1IdentityReverts++;
    }

    if ((isSummaryRevert || isSha1Revert) && prev) {
      const prevPseudo = prev.user ? pseudonyms.get(prev.user) : undefined;
      if (curPseudo && prevPseudo) {
        const pairKey = `${curPseudo} ↺ ${prevPseudo}`;
        revertPairs.set(pairKey, (revertPairs.get(pairKey) ?? 0) + 1);
      }
    }
  }

  const monthlyVelocity: MonthlyVelocityBucket[] = [...monthlyMap.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, b]) => ({
      month,
      revisions: b.revisions,
      summaryReverts: b.summaryReverts,
      sha1IdentityReverts: b.sha1IdentityReverts,
      distinctActors: b.actors.size,
      netBytesDelta: b.netBytesDelta,
      maxAbsByteDelta: b.maxAbsByteDelta,
    }));

  return {
    pageTitle,
    totalRevisions: sorted.length,
    fromRevId: sorted[0]?.revId,
    toRevId: sorted[sorted.length - 1]?.revId,
    fromTimestamp: sorted[0]?.timestamp,
    toTimestamp: sorted[sorted.length - 1]?.timestamp,
    distinctActors: pseudonyms.size,
    summaryReverts,
    sha1IdentityReverts,
    topRevertPairs: [...revertPairs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15),
    topActorsByRevisions: [...actorRevCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15),
    monthlyVelocity,
  };
}

/** One calendar year (UTC) of `yearlyPressure`. */
export interface YearlyPressure {
  year: number;
  /** Revisions of the page made that year. */
  edits: number;
  /** Of those, revisions that were reverted states. */
  revertedEdits: number;
  /** `revertedEdits / edits`; null in a year without edits. */
  revertedShare: number | null;
  /** Talk-page revisions made that year. */
  talkEdits: number;
  /** Protection log entries that set or changed protection (`protect` and `modify`; not `unprotect`). */
  protections: number;
  /** Of those, entries whose comment names a content dispute (`reasonCategory: "content_dispute"`). */
  contentDisputeProtections: number;
}

export interface YearlyPressureInput {
  /** Timestamps of the talk page's revisions, e.g. from `fetchRevisionMetadata("Talk:…")`. */
  talkTimestamps: readonly string[];
  /** The page's protection log, from `fetchProtectionLogs`. */
  protections: readonly Pick<ProtectionLogEvent, "timestamp" | "action" | "reasonCategory">[];
  /** Revision IDs of reverted states. Default: `findRevertedStates(metadata)`. */
  revertedStates?: ReadonlySet<number>;
}

/**
 * Per calendar year (UTC), from the first year any input touches to the
 * last, with zeros in between: the page's edits and how many were reverted
 * states, talk-page edits, and protections, counting those whose stated reason
 * is a content dispute. These are counts of what the histories record; reading
 * a year as settled or contested is left to the caller. Citation density per
 * year can be added from analyzed revisions with `countCitations` in
 * `@refract-org/analyzers`.
 */
export function yearlyPressure(metadata: readonly RevisionMetadata[], input: YearlyPressureInput): YearlyPressure[] {
  const revertedStates = input.revertedStates ?? findRevertedStates(metadata);
  const protections = input.protections.filter((p) => p.action === "protect" || p.action === "modify");
  const yearOf = (timestamp: string) => Number(timestamp.slice(0, 4));
  let first = Number.POSITIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;
  for (const timestamp of [
    ...metadata.map((m) => m.timestamp),
    ...input.talkTimestamps,
    ...protections.map((p) => p.timestamp),
  ]) {
    first = Math.min(first, yearOf(timestamp));
    last = Math.max(last, yearOf(timestamp));
  }

  const rows = new Map<number, YearlyPressure>();
  for (let year = first; year <= last; year++) {
    rows.set(year, {
      year,
      edits: 0,
      revertedEdits: 0,
      revertedShare: null,
      talkEdits: 0,
      protections: 0,
      contentDisputeProtections: 0,
    });
  }
  const row = (timestamp: string) => rows.get(yearOf(timestamp)) as YearlyPressure;
  for (const m of metadata) {
    const r = row(m.timestamp);
    r.edits++;
    if (revertedStates.has(m.revId)) r.revertedEdits++;
  }
  for (const timestamp of input.talkTimestamps) row(timestamp).talkEdits++;
  for (const p of protections) {
    const r = row(p.timestamp);
    r.protections++;
    if (p.reasonCategory === "content_dispute") r.contentDisputeProtections++;
  }
  for (const r of rows.values()) r.revertedShare = r.edits > 0 ? r.revertedEdits / r.edits : null;
  return [...rows.values()];
}
