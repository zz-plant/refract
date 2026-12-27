import type { ActorCohortSummary, EvidenceEvent, Revision } from "@refract-org/evidence-graph";
import { EVENT_SCHEMA_VERSION } from "@refract-org/evidence-graph";
import {
  computeCertaintyProfile,
  computeContentChange,
  computeDirectionSignal,
  computeEditMagnitude,
  extractKeyTerms,
  extractQuantitativeFindings,
} from "./semantic-enrichment.js";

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
  createActorCohortAnnotator(revisions)(events);
  return events;
}

/**
 * Build the actor-cohort annotator once for a run's revisions. Streaming callers
 * use it to attach identical `actorCohort` metadata to event batches without
 * rebuilding the revision and pseudonym maps for every batch.
 */
export function createActorCohortAnnotator(revisions: readonly Revision[]): (events: EvidenceEvent[]) => void {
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
  if (pseudonyms.size === 0) return () => {};

  return (events: EvidenceEvent[]) => {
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
  };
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
  // The same before/after text recurs across events (a removed sentence that
  // comes back, repeated citation markup); reuse the analysis with a bound.
  const profileCache = new Map<string, ReturnType<typeof computeCertaintyProfile>>();
  const keyTermCache = new Map<string, string[]>();
  const CACHE_LIMIT = 1024;
  const profileOf = (text: string) => {
    if (!text) return computeCertaintyProfile(text);
    const cached = profileCache.get(text);
    if (cached) return { ...cached };
    const profile = computeCertaintyProfile(text);
    if (profileCache.size >= CACHE_LIMIT) profileCache.clear();
    profileCache.set(text, profile);
    return { ...profile };
  };
  const keyTermsOf = (text: string) => {
    if (!text) return [];
    const cached = keyTermCache.get(text);
    if (cached) return [...cached];
    const terms = extractKeyTerms(text);
    if (keyTermCache.size >= CACHE_LIMIT) keyTermCache.clear();
    keyTermCache.set(text, terms);
    return [...terms];
  };

  for (const event of events) {
    (event as unknown as Record<string, unknown>).schemaVersion = EVENT_SCHEMA_VERSION;
    const before = event.before || "";
    const after = event.after || "";
    const text = after || before;
    event.editMagnitude = computeEditMagnitude(before.length, after.length);
    event.contentChange = computeContentChange(event.eventType, before, after);
    event.keyTerms = keyTermsOf(text);
    const beforeProfile = profileOf(before);
    const afterProfile = profileOf(after);
    event.certaintyProfile = after ? afterProfile : beforeProfile;
    event.directionSignal = computeDirectionSignal(beforeProfile, afterProfile);
    event.quantitativeFindings = extractQuantitativeFindings(text);
  }

  if (revisions && revisions.length > 0) {
    annotateActorCohorts(events, revisions);
  }

  return events;
}
