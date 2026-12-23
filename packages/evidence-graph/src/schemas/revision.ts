// Revision and diff — raw Wikipedia data types

/**
 * The kind of account that made a revision: a registered account, a logged-out
 * edit shown by its IP address, a temporary account (what a logged-out edit
 * makes on wikis that no longer show IPs), or an account in the wiki's bot
 * group. It says nothing about who the editor is, and the account's name is
 * never carried with it.
 */
export type ActorClass = "registered" | "ip" | "temporary" | "bot";

/**
 * How old the account was when it made the revision, in steps coarse enough
 * not to single an account out: less than a day, a week, or 30 days, or older.
 */
export type AccountAge = "under_a_day" | "under_a_week" | "under_a_month" | "older";

/**
 * A part of a revision an administrator hid from public view: its text, its
 * edit summary, or the name of the account that made it.
 */
export type HiddenField = "text" | "summary" | "editor";

export interface Revision {
  revId: number;
  parentId?: number; // Source parent when available
  contentAvailable?: boolean; // false when source text was withheld
  /** The parts the wiki says are hidden, when any are. The parts themselves are blank or absent. */
  hidden?: HiddenField[];
  pageId: number;
  pageTitle: string;
  timestamp: string; // ISO 8601
  user?: string; // Editor username (may be hidden via oversight)
  comment: string; // Edit summary
  content: string; // Full wikitext
  size: number; // Bytes
  minor: boolean;
  /** The kind of account that made it, when known. See ActorClass. */
  actorClass?: ActorClass;
  /** That account's age at the edit, when known; never for an IP edit. See AccountAge. */
  accountAge?: AccountAge;
}

export interface DiffResult {
  fromRevId: number;
  toRevId: number;
  lines: DiffLine[];
  sections: SectionChange[];
  sizeDelta: number;
}

export interface DiffLine {
  type: "added" | "removed" | "unchanged";
  content: string;
  lineNumber: number;
}

export interface Section {
  title: string;
  level: number; // 1 = lead, 2 = == Section ==, 3 = === Subsection ===
  content: string;
  byteOffset: number;
}

export interface SectionChange {
  section: string;
  changeType: "added" | "removed" | "modified" | "moved" | "unchanged";
  /** For `moved`: the title the section had before it was renamed. */
  fromSection?: string;
  fromContent?: string;
  toContent?: string;
}
