/**
 * Requests for comment and move requests, read from a talk page's edit summaries: which formal process a summary
 * names, the result a closing summary states, and one span per discussion with when it opened, when a summary said it
 * closed, and how many edits it drew. English edit summaries only. Pure: no network, no clock.
 */

/** A formal process an edit summary names: a request for comment, a move request, or a close. */
export type TalkProcessKind = "rfc" | "move" | "closed";

/** The stated result of a closed discussion, when the closing summary names one. */
export type CloseOutcome = "consensus" | "no consensus" | "moved" | "not moved" | "withdrawn";

const RFC = /\brfc\b|\brequests? for comments?\b/i;
// "RM" only in capitals: "rm" is how summaries abbreviate "remove".
const isMove = (s: string) => /\brequested moves?\b|\bmove requests?\b/i.test(s) || /\bRM\b/.test(s);
const CLOSE = /\b(?:clos(?:e|ed|ing|ure))\b/i;
const CLOSABLE = /\brfc\b|\brequests? for comments?\b|\bdiscussion\b|\bconsensus\b|\bmoves?\b/i;

/** A summary with each section heading (between comment marks, as summaries write it) replaced by a space. */
function withoutHeadings(summary: string): string {
  let out = "";
  let at = 0;
  for (;;) {
    const open = summary.indexOf("/*", at);
    const close = open < 0 ? -1 : summary.indexOf("*/", open + 2);
    if (close < 0) return out + summary.slice(at);
    out += `${summary.slice(at, open)} `;
    at = close + 2;
  }
}

/**
 * The standard result a closing summary states, or undefined when it names none. `isMoveProcess` says the summary
 * is about a move request, where "keep" means not moved and "moved" is a result.
 */
export function parseCloseOutcome(summary: string, isMoveProcess = false): CloseOutcome | undefined {
  if (/\bwithdr(?:awn|ew|awal)\b/i.test(summary)) return "withdrawn";
  if (/\b(?:not\s+moved|no\s+move|do\s+not\s+move)\b/i.test(summary)) return "not moved";
  // The section heading ("/* Requested move */") names the process, not the result, so "keep" is read without it.
  const said = withoutHeadings(summary);
  if (isMoveProcess && /\bkeep\b/i.test(said) && !/\bmove(?:d)?\b/i.test(said)) return "not moved";
  if (/\bno\s+consensus\b/i.test(summary)) return "no consensus";
  if (isMoveProcess && /\bmoved\b/i.test(summary)) return "moved";
  if (/\bconsensus\b/i.test(summary)) return "consensus";
  return undefined;
}

export interface SummaryProcesses {
  /** In this order when present: "rfc", "move", "closed". */
  processes: TalkProcessKind[];
  /** Only for a summary that closes something. */
  closeOutcome?: CloseOutcome;
}

/**
 * The processes one edit summary names. A summary closes something when it says close, closed, closing or closure
 * and names a request for comment, a discussion, consensus or a move.
 */
export function summaryProcesses(summary: string): SummaryProcesses {
  const processes: TalkProcessKind[] = [];
  const move = isMove(summary);
  if (RFC.test(summary)) processes.push("rfc");
  if (move) processes.push("move");
  const closed = CLOSE.test(summary) && (CLOSABLE.test(summary) || move);
  if (!closed) return { processes };
  processes.push("closed");
  const closeOutcome = parseCloseOutcome(summary, move);
  return closeOutcome ? { processes, closeOutcome } : { processes };
}

/** One talk-page edit to a named section. */
export interface ProcessEdit {
  revId: number;
  timestamp: string;
  /** The section heading the edit summary names. */
  section: string;
  processes?: readonly TalkProcessKind[];
  closeOutcome?: CloseOutcome;
  /** A per-run pseudonym number for the editor, never a name; used only to count distinct editors. */
  actor?: number;
}

/** One discussion in which an edit summary named a request for comment or a move request. */
export interface ProcessSpan {
  /** "rfc" when any edit named a request for comment, else "move". */
  kind: "rfc" | "move";
  opened: string;
  /** The first edit in the discussion whose summary says it closed; null when none did. */
  closed: string | null;
  edits: number;
  /** Distinct `actor` numbers among the edits; absent when no edit had one. */
  actors?: number;
  /** The latest stated close result. */
  outcome?: CloseOutcome;
  /** The latest edit's revision. */
  revId: number;
  /** The heading, when `keepHeading` accepts it; otherwise null. */
  heading: string | null;
}

export interface ProcessSpanOptions {
  /** Edits to one heading more than this many days apart are separate discussions. Default 120. */
  gapDays?: number;
  /** Which headings to keep. Default: none, since a heading can name an editor. */
  keepHeading?: (heading: string) => boolean;
}

const DAY = 86_400_000;

/**
 * One span per discussion that named a request for comment or a move request, oldest first. Edits are grouped by
 * heading (trimmed, case folded); a heading's edits split into separate discussions at gaps over `gapDays`.
 */
export function talkProcesses(edits: readonly ProcessEdit[], options: ProcessSpanOptions = {}): ProcessSpan[] {
  const gap = (options.gapDays ?? 120) * DAY;
  const keepHeading = options.keepHeading ?? (() => false);
  const byHeading = new Map<string, ProcessEdit[]>();
  for (const e of [...edits].sort((a, b) => a.timestamp.localeCompare(b.timestamp))) {
    const k = e.section.trim().toLowerCase();
    if (!k) continue;
    const list = byHeading.get(k);
    if (list) list.push(e);
    else byHeading.set(k, [e]);
  }
  const out: ProcessSpan[] = [];
  for (const list of byHeading.values()) {
    const runs: ProcessEdit[][] = [];
    for (const e of list) {
      const run = runs.at(-1);
      if (run && Date.parse(e.timestamp) - Date.parse(run[run.length - 1].timestamp) <= gap) run.push(e);
      else runs.push([e]);
    }
    for (const run of runs) {
      const kinds = new Set(run.flatMap((e) => e.processes ?? []));
      if (!kinds.has("rfc") && !kinds.has("move")) continue;
      const closed = run.find((e) => e.processes?.includes("closed"))?.timestamp ?? null;
      const outcome = [...run].reverse().find((e) => e.closeOutcome)?.closeOutcome;
      const actors = new Set<number>();
      for (const e of run) if (e.actor !== undefined) actors.add(e.actor);
      const heading = run[0].section.trim();
      out.push({
        kind: kinds.has("rfc") ? "rfc" : "move",
        opened: run[0].timestamp,
        closed,
        edits: run.length,
        ...(actors.size ? { actors: actors.size } : {}),
        ...(outcome ? { outcome } : {}),
        revId: run[run.length - 1].revId,
        heading: keepHeading(heading) ? heading : null,
      });
    }
  }
  return out.sort((a, b) => a.opened.localeCompare(b.opened));
}
