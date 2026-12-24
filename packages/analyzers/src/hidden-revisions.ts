import type { DeterministicFact, EvidenceEvent, HiddenField, Revision } from "@refract-org/evidence-graph";
import { redactEditorIdentity } from "@refract-org/evidence-graph";

/**
 * An entry in a page's public log of revisions hidden or shown again.
 * `@refract-org/ingestion`'s `fetchVisibilityLogs` returns this shape.
 */
export interface VisibilityLogRecord {
  logId: number;
  timestamp: string;
  /** The reason given, as written. Undefined when the log itself hides it. */
  reason?: string;
  revisionIds: readonly number[];
  /** The parts hidden before the entry. */
  before: readonly HiddenField[];
  /** The parts hidden after it. */
  after: readonly HiddenField[];
}

export interface RevisionHidingOptions {
  /**
   * Also report a hiding of a revision older than those given, when the log dates it at or after
   * this ISO time: a run that reads only recent edits still learns that an old one was just hidden.
   * Without it, only the revisions given are reported on.
   */
  loggedSince?: string;
}

const FIELDS: readonly HiddenField[] = ["text", "summary", "editor"];
const list = (fields: readonly HiddenField[]) => (fields.length > 0 ? fields.join(",") : "none");

/**
 * A `revision_hidden` event for each time an administrator hid part of a revision from public view:
 * which revision (`toRevisionId`), which parts, when, and the reason logged, with editors' names
 * redacted from it. The event says nothing of what the hidden part held: `before` and `after` are
 * empty, and the administrator is not named.
 *
 * Hidings come from `log`. A part the wiki marks hidden on a revision that no entry accounts for,
 * because it was suppressed, logged under an earlier title, or read from a source without a log,
 * gets an event with date and reason `unknown`; its `timestamp` is then the revision's own, since
 * the field cannot be empty. A hiding later undone is still reported, with `current=none`.
 */
export function buildRevisionHiddenEvents(
  revisions: readonly Revision[],
  log: readonly VisibilityLogRecord[],
  options: RevisionHidingOptions = {},
): EvidenceEvent[] {
  const given = new Map(revisions.map((r) => [r.revId, r]));
  const oldest = revisions.reduce((min, r) => Math.min(min, r.revId), Number.POSITIVE_INFINITY);
  const since = options.loggedSince === undefined ? Number.POSITIVE_INFINITY : Date.parse(options.loggedSince);
  const entriesWithTs = log.map((entry) => ({ entry, ts: Date.parse(entry.timestamp) }));
  entriesWithTs.sort((a, b) => a.ts - b.ts || a.entry.logId - b.entry.logId);

  // What the log leaves hidden on each revision, for one that was not itself read.
  const logged = new Map<number, readonly HiddenField[]>();
  for (const { entry } of entriesWithTs) for (const id of entry.revisionIds) logged.set(id, entry.after);

  const events: EvidenceEvent[] = [];

  const hiding = (
    revisionId: number,
    fields: readonly HiddenField[],
    timestamp: string,
    facts: DeterministicFact[],
  ): EvidenceEvent => {
    const revision = given.get(revisionId);
    const current = revision ? (revision.hidden ?? []) : (logged.get(revisionId) ?? []);
    return {
      eventType: "revision_hidden",
      fromRevisionId: revision?.parentId ?? 0,
      toRevisionId: revisionId,
      section: "",
      before: "",
      after: "",
      deterministicFacts: [
        { fact: "revision_hidden", detail: `fields=${list(fields)} current=${list(current)}` },
        ...facts,
        ...(revision ? [{ fact: "revision_timestamp", detail: revision.timestamp }] : []),
      ],
      layer: "observed",
      timestamp,
    };
  };

  for (const { entry, ts } of entriesWithTs) {
    const fields = FIELDS.filter((f) => entry.after.includes(f) && !entry.before.includes(f));
    if (fields.length === 0) continue;
    const isRecentEnough = ts >= since;
    let cachedReason: string | undefined;
    for (const id of entry.revisionIds) {
      const isGiven = given.has(id);
      if (!isGiven && !(id < oldest && isRecentEnough)) continue;
      cachedReason ??= entry.reason === undefined ? "unknown" : redactEditorIdentity(entry.reason) || "none given";
      events.push(
        hiding(id, fields, entry.timestamp, [
          { fact: "hiding_date", detail: entry.timestamp },
          { fact: "hiding_reason", detail: cachedReason },
          { fact: "hiding_log_event", detail: `logId=${entry.logId}` },
        ]),
      );
    }
  }

  for (const revision of revisions) {
    const explained = logged.get(revision.revId) ?? [];
    const unexplained = (revision.hidden ?? []).filter((f) => !explained.includes(f));
    if (unexplained.length === 0) continue;
    events.push(
      hiding(revision.revId, unexplained, revision.timestamp, [
        { fact: "hiding_date", detail: "unknown" },
        { fact: "hiding_reason", detail: "unknown" },
      ]),
    );
  }

  return events;
}

/** The revisions these events say have their text hidden now, by ID. */
export function revisionsWithHiddenText(events: readonly EvidenceEvent[]): Set<number> {
  const ids = new Set<number>();
  for (const event of events) {
    if (event.eventType !== "revision_hidden") continue;
    const current = event.deterministicFacts.find((f) => f.fact === "revision_hidden")?.detail?.split("current=")[1];
    if (current?.split(",").includes("text")) ids.add(event.toRevisionId);
  }
  return ids;
}
