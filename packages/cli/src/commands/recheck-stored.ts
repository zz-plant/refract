import type { Revision } from "@refract-org/evidence-graph";
import type { MediaWikiClient, RevisionMetadata } from "@refract-org/ingestion";

/** Stored revisions compared with what the wiki shows of them now. */
export interface Recheck {
  /** Whether the wiki still has exactly these revisions in this range, so the stored ones can stand in for a fetch. */
  current: boolean;
  /** The stored revisions the wiki still has, without any text, edit summary or name hidden since they were stored. */
  revisions: Revision[];
  /** Whether anything was taken out of them. */
  changed: boolean;
  /** Stored revisions the wiki no longer shows at all. */
  goneRevisionIds: number[];
}

/** `stored` as the wiki shows it now: its text kept unless hidden, its edit summary and account from `now`. */
function asShown(stored: Revision, now: RevisionMetadata): { revision: Revision; changed: boolean } {
  const textHidden = now.hidden?.includes("text") ?? false;
  // Spread first, so a revision nothing has happened to keeps its key order: review state is compared as JSON.
  const revision: Revision = {
    ...stored,
    comment: now.comment,
    ...(textHidden ? { content: "", contentAvailable: false } : {}),
  };
  for (const key of ["hidden", "user", "actorClass"] as const) {
    if (now[key] === undefined) delete revision[key];
    else Object.assign(revision, { [key]: now[key] });
  }
  const changed =
    (textHidden && (stored.content !== "" || stored.contentAvailable !== false)) ||
    stored.comment !== now.comment ||
    (stored.user !== undefined && now.user === undefined) ||
    (stored.hidden ?? []).join() !== (now.hidden ?? []).join();
  return { revision, changed };
}

/**
 * Asks the wiki, without downloading any text (500 revisions a request), what it still shows of
 * revisions stored by an earlier run. An administrator can hide a revision's text, summary or
 * editor at any time, and a copy kept from before would otherwise go on showing it.
 *
 * `stored` is every revision held between the first and the last of them, oldest first.
 */
export async function recheckStored(
  client: Pick<MediaWikiClient, "fetchRevisionMetadata">,
  pageTitle: string,
  stored: readonly Revision[],
): Promise<Recheck> {
  if (stored.length === 0) return { current: true, revisions: [], changed: false, goneRevisionIds: [] };
  const from = stored[0].revId;
  const to = stored[stored.length - 1].revId;
  const metadata = (
    await client.fetchRevisionMetadata(pageTitle, { direction: "newer", startRevId: from, endRevId: to })
  ).filter((m) => m.revId >= from && m.revId <= to);
  const shown = new Map(metadata.map((m) => [m.revId, m]));

  const revisions: Revision[] = [];
  const goneRevisionIds: number[] = [];
  let changed = false;
  for (const rev of stored) {
    const now = shown.get(rev.revId);
    if (!now) {
      goneRevisionIds.push(rev.revId);
      continue;
    }
    const result = asShown(rev, now);
    revisions.push(result.revision);
    changed ||= result.changed;
  }
  return {
    current: goneRevisionIds.length === 0 && shown.size === stored.length,
    revisions,
    changed: changed || goneRevisionIds.length > 0,
    goneRevisionIds,
  };
}
