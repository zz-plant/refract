import type { HiddenField } from "@refract-org/evidence-graph";

/**
 * An entry in a page's public log of revisions hidden from view or shown again (MediaWiki's
 * "revision deletion"). It never carries the administrator's name, nor what was hidden.
 */
export interface VisibilityLogEvent {
  logId: number;
  timestamp: string;
  /** The reason given, as written; it can name an editor, so redact it before showing it. Undefined when the log hides it. */
  reason?: string;
  /** The revisions the entry changed. */
  revisionIds: number[];
  /** The parts hidden before the entry. */
  before: HiddenField[];
  /** The parts hidden after it: with a part `before` lacks, a hiding; without one it has, a showing. */
  after: HiddenField[];
}

interface RawVisibility {
  bitmask?: number;
  content?: boolean;
  comment?: boolean;
  user?: boolean;
}

/** A `delete/revision` entry as `list=logevents` returns it with `formatversion=2`. */
export interface RawVisibilityLogEntry {
  logid: number;
  timestamp: string;
  comment?: string;
  commenthidden?: boolean;
  params?: {
    type?: string;
    ids?: Array<number | string>;
    old?: RawVisibility;
    new?: RawVisibility;
  };
}

/** MediaWiki's bits for a hidden text, edit summary and account name. */
const FIELD_BITS: Array<[HiddenField, number, "content" | "comment" | "user"]> = [
  ["text", 1, "content"],
  ["summary", 2, "comment"],
  ["editor", 4, "user"],
];

function fieldsOf(raw: RawVisibility | undefined): HiddenField[] {
  if (!raw) return [];
  return FIELD_BITS.filter(([, bit, name]) => raw[name] ?? ((raw.bitmask ?? 0) & bit) !== 0).map(([field]) => field);
}

/**
 * A log entry read into the revisions and parts it names. Undefined for one that names no revision
 * of a live page: its details are hidden, or it is about a file or an already deleted page.
 */
export function visibilityLogEvent(entry: RawVisibilityLogEntry): VisibilityLogEvent | undefined {
  const { params } = entry;
  // "oldid" is the name the oldest entries use for "revision".
  if (!params?.ids || !params.new || (params.type !== "revision" && params.type !== "oldid")) return undefined;
  const revisionIds = params.ids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0);
  if (revisionIds.length === 0) return undefined;
  return {
    logId: entry.logid,
    timestamp: entry.timestamp,
    ...(entry.commenthidden ? {} : { reason: entry.comment ?? "" }),
    revisionIds,
    before: fieldsOf(params.old),
    after: fieldsOf(params.new),
  };
}
