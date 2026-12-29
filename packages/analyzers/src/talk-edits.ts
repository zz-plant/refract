/**
 * Which talk-page sections were being edited around the time of an article
 * edit, read from the talk page's revision list. An edit summary opens with
 * the section's heading, so no talk page is fetched. No result says who made
 * an edit: a heading that may name an editor is dropped, its edits with it.
 */
import { redactEditorIdentity } from "@refract-org/evidence-graph";
import { type CloseOutcome, summaryProcesses, type TalkProcessKind } from "./talk-processes.js";

/** What talkEdits needs to know of each talk-page revision. A client's revision metadata fits. */
export interface TalkEditMetadata {
  revId: number;
  timestamp: string;
  comment?: string;
}

/** One talk-page edit to a named section. `talkProcesses` takes these as they are. */
export interface TalkEdit {
  revId: number;
  timestamp: string;
  /** The section's heading, as a reader sees it. MediaWiki cuts long ones short in a summary. */
  section: string;
  /** The formal processes the summary names, as `summaryProcesses` reads them. Absent when it names none. */
  processes?: TalkProcessKind[];
  /** The result a closing summary states. */
  closeOutcome?: CloseOutcome;
}

export interface TalkWindow {
  /** Days before the moment. Default 30. */
  beforeDays?: number;
  /** Days after the moment. Default 7. */
  afterDays?: number;
}

/** The edits to one talk-page section inside a window. */
export interface TalkSectionActivity {
  section: string;
  edits: number;
  /** The latest edit in the window, whose version of the talk page has the discussion as it stood then. */
  revId: number;
  timestamp: string;
  /** The formal processes any of the edits named, in the order "rfc", "move", "closed". Absent when none did. */
  processes?: TalkProcessKind[];
  /** The latest result a closing summary stated in the window. */
  closeOutcome?: CloseOutcome;
}

const EDIT_WORDS =
  "edits?|reverts?|reversions?|changes?|comments?|contributions?|additions?|removals?|deletions?|actions?|behavior|behaviour|conduct|proposals?|rewrite";

/** Headings that may name an editor. Dropping one too many loses a section; one too few publishes a name. */
const NAMES_EDITOR: readonly RegExp[] = [
  // What redactEditorIdentity leaves where it found a user link, an address or a user template.
  /\[editor\]/,
  /\buser(?:[\s_]?talk)?\s?:/i,
  /\bspecial\s?:\s?contrib/i,
  /@\s?[\p{L}\p{N}]/u,
  /~~~|\(UTC\)/,
  /\bsock(?:s|puppets?|puppetry)?\b/i,
  // "X's edits"
  new RegExp(`(?:^|\\s)[^\\s'’]{1,85}['’]s\\s(?:${EDIT_WORDS})\\b`, "iu"),
  // "Editor42": letters, then two digits or more.
  /(?<![\p{L}\p{N}])\p{L}{3,85}\d{2,}(?![\p{L}\p{N}])/u,
];

/** "Edits by X" and "Reply to X" name someone when the next word has a capital or a digit. */
const BEFORE_NAME: readonly RegExp[] = [
  new RegExp(`\\b(?:${EDIT_WORDS}|harassment|attacks?)\\s(?:[^,;:]{0,60}\\s)?(?:by|from)\\s(\\S)`, "giu"),
  /\b(?:reply|replies|responses?|questions?|messages?|notes?|notice|warning|thanks|apology|complaint|answers?)\s(?:to|for)\s(\S)/giu,
];

function mayNameEditor(heading: string): boolean {
  return (
    NAMES_EDITOR.some((pattern) => pattern.test(heading)) ||
    BEFORE_NAME.some((pattern) => [...heading.matchAll(pattern)].some((m) => /[\p{Lu}\p{N}]/u.test(m[1])))
  );
}

/** Subheadings most long discussions reuse, which don't say what was discussed. */
const GENERIC =
  /^(?:survey|(?:(?:threaded|extended|further|general) )?discussion|comments?|responses?|votes?|voting|outdent|untitled|new section|(?:(?:arbitrary|arb\.?|section) ){0,2}break(?: ?\(?\d+\)?)?)$/i;

/** The heading an edit summary opens with, between its comment marks. */
function summaryHeading(summary: string): string | null {
  const open = summary.indexOf("/*");
  const close = open < 0 ? -1 : summary.indexOf("*/", open + 2);
  return close < 0 ? null : summary.slice(open + 2, close);
}

/** Markup taken out as MediaWiki takes it out of a heading's anchor: links read as their text. */
const plainHeading = (heading: string) =>
  heading
    .replace(/\[\[:?([^[\]]*)\]\]/g, (_, link: string) => link.slice(link.indexOf("|") + 1))
    .replace(/'{2,}/g, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * The talk-page edits whose summaries name a section, oldest first.
 *
 * Left out: edits to no named section, headings that may name an editor
 * ("Edits by X", "X's edits", "Reply to X", links to user pages, @mentions,
 * words shaped like a user name), and subheadings that long discussions reuse
 * ("Survey", "Arbitrary break"). Before about mid-2004 summaries carry no
 * headings.
 */
export function talkEdits(metadata: readonly TalkEditMetadata[]): TalkEdit[] {
  const edits: TalkEdit[] = [];
  for (const { revId, timestamp, comment } of metadata) {
    const summary = redactEditorIdentity(comment ?? "");
    const heading = summaryHeading(summary);
    const section = heading === null ? "" : plainHeading(heading);
    if (!section || GENERIC.test(section) || mayNameEditor(section)) continue;
    const { processes, closeOutcome } = summaryProcesses(summary);
    edits.push({
      revId,
      timestamp,
      section,
      ...(processes.length ? { processes } : {}),
      ...(closeOutcome ? { closeOutcome } : {}),
    });
  }
  return edits.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.revId - b.revId);
}

const DAY_MS = 86_400_000;
const PROCESS_ORDER: readonly TalkProcessKind[] = ["rfc", "move", "closed"];

/**
 * The talk-page sections edited around a moment, such as an article edit's
 * timestamp: most edits first, then the latest edited. Headings that differ
 * only in case are one section.
 *
 * It says what was being edited at the time, not what caused the edit. On
 * ism.wiki, the most-edited section was about the change 36% of the time.
 * Keeping only headings that name the lead or a word the edit changed was
 * right 9 times in 11, so filter by heading before you link the two.
 */
export function talkActivityAround(
  edits: readonly TalkEdit[],
  timestamp: string,
  window: TalkWindow = {},
): TalkSectionActivity[] {
  const { beforeDays = 30, afterDays = 7 } = window;
  const moment = Date.parse(timestamp);
  if (Number.isNaN(moment)) throw new RangeError(`Invalid timestamp: ${timestamp}.`);
  if (!(beforeDays >= 0 && afterDays >= 0)) throw new RangeError("beforeDays and afterDays must not be negative.");
  const from = moment - beforeDays * DAY_MS;
  const to = moment + afterDays * DAY_MS;

  const inWindow = edits
    .map((edit) => ({ edit, time: Date.parse(edit.timestamp) }))
    .filter(({ time }) => time >= from && time <= to)
    .sort((a, b) => a.time - b.time || a.edit.revId - b.edit.revId);
  const sections = new Map<string, TalkSectionActivity>();
  for (const { edit } of inWindow) {
    const key = edit.section.toLowerCase();
    const before = sections.get(key);
    const named = new Set([...(before?.processes ?? []), ...(edit.processes ?? [])]);
    const closeOutcome = edit.closeOutcome ?? before?.closeOutcome;
    sections.set(key, {
      section: edit.section,
      edits: (before?.edits ?? 0) + 1,
      revId: edit.revId,
      timestamp: edit.timestamp,
      ...(named.size ? { processes: PROCESS_ORDER.filter((kind) => named.has(kind)) } : {}),
      ...(closeOutcome ? { closeOutcome } : {}),
    });
  }
  return [...sections.values()].sort(
    (a, b) => b.edits - a.edits || Date.parse(b.timestamp) - Date.parse(a.timestamp) || b.revId - a.revId,
  );
}
