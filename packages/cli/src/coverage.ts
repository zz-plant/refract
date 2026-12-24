import type { Revision } from "@refract-org/evidence-graph";
import { plainNote } from "./plain-notes.js";
import { plural } from "./plural.js";

export interface HistoryRequest {
  fromRevisionId?: number;
  toRevisionId?: number;
  since?: string;
  limit?: number;
}
export interface HistoryCoverage {
  requested: HistoryRequest;
  observed: { fromRevisionId: number | null; toRevisionId: number | null; revisionCount: number };
  status: "complete" | "partial" | "insufficient" | "unknown";
  missingRevisionIds: number[];
  unavailableRevisionIds: number[];
  truncated: boolean;
  notes: string[];
}

/**
 * Revisions whose text an administrator hid and a later readable revision follows. Waiting never
 * brings such text back, and the readable revisions on either side can still be compared, so it need
 * not hold a review up. A revision unreadable for any other reason is not among them, nor is a hidden
 * last one: what it left on the page is unknown until another edit follows it.
 */
export function hiddenAndPassed(revisions: Revision[]): Set<number> {
  const lastReadable = revisions.map((r) => r.contentAvailable !== false).lastIndexOf(true);
  return new Set(
    revisions
      .slice(0, Math.max(lastReadable, 0))
      .filter((r) => r.contentAvailable === false && r.hidden?.includes("text"))
      .map((r) => r.revId),
  );
}

/**
 * `passed` are unreadable revisions the caller compares across (see `hiddenAndPassed`): still listed
 * as unavailable, but not a reason to call the history partial.
 */
export function describeCoverage(
  revisions: Revision[],
  requested: HistoryRequest = {},
  truncated = false,
  passed: ReadonlySet<number> = new Set(),
): HistoryCoverage {
  const ids = new Set(revisions.map((r) => r.revId));
  const missing = new Set<number>();
  for (const id of [requested.fromRevisionId, requested.toRevisionId]) {
    if (id !== undefined && !ids.has(id)) missing.add(id);
  }
  for (let i = 1; i < revisions.length; i++) {
    const parent = revisions[i].parentId;
    if (parent !== undefined && parent !== revisions[i - 1].revId) missing.add(parent);
  }
  const unavailable = revisions.filter((r) => r.contentAvailable === false).map((r) => r.revId);
  const unknown = revisions.slice(1).some((r) => r.parentId === undefined);
  const notes: string[] = [];
  if (requested.limit)
    notes.push(`Selection is limited to ${requested.limit} revisions; it is not the entire history.`);
  if (requested.since) notes.push("Transitions from before the requested timestamp are outside this selection.");
  if (missing.size) notes.push("Requested endpoints or intervening parent revisions are missing.");
  const unexplained = unavailable.filter((id) => !passed.has(id));
  if (unexplained.length) notes.push("Some source text is unavailable; those transitions were not analyzed.");
  if (passed.size) {
    notes.push(
      `Administrators hid the text of ${passed.size === 1 ? "revision" : "revisions"} ${[...passed].join(", ")}; the readable revisions on either side are compared with each other.`,
    );
    const first = revisions.find((r) => !passed.has(r.revId));
    if (first && passed.has(revisions[0].revId)) {
      notes.push(
        `The starting revision ${revisions[0].revId} is one of them, so what changed between it and revision ${first.revId} cannot be shown.`,
      );
    }
  }
  if (unknown) notes.push("Parent links are unavailable for some inputs; continuity is unverified.");
  if (truncated) notes.push("The fetch limit was reached before the requested end. Increase --limit and resume.");
  if (revisions.length < 2) notes.push("At least two revisions are needed to compare text.");
  return {
    requested,
    observed: {
      fromRevisionId: revisions[0]?.revId ?? null,
      toRevisionId: revisions.at(-1)?.revId ?? null,
      revisionCount: revisions.length,
    },
    status:
      missing.size || unexplained.length || truncated
        ? "partial"
        : revisions.length < 2
          ? "insufficient"
          : unknown
            ? "unknown"
            : "complete",
    missingRevisionIds: [...missing],
    unavailableRevisionIds: unavailable,
    truncated,
    notes,
  };
}

export function formatCoverage(coverage: HistoryCoverage): string {
  const { observed } = coverage;
  return `Coverage: ${coverage.status}; ${plural(observed.revisionCount, "revision")} (${observed.fromRevisionId ?? "none"} → ${observed.toRevisionId ?? "none"}).${coverage.notes.length ? ` ${coverage.notes.map(plainNote).join(" ")}` : ""}`;
}

/** Never compare across a known missing parent, or across unavailable content unless it is in `passed`. */
export function contiguousRevisionGroups(revisions: Revision[], passed: ReadonlySet<number> = new Set()): Revision[][] {
  const groups: Revision[][] = [];
  let current: Revision[] = [];
  let previousId: number | undefined;
  for (const revision of revisions) {
    if (revision.parentId !== undefined && revision.parentId !== previousId) current = [];
    previousId = revision.revId;
    if (revision.contentAvailable === false) {
      if (!passed.has(revision.revId)) current = [];
      continue;
    }
    if (!current.length) groups.push(current);
    current.push(revision);
  }
  return groups;
}
