import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { annotateEvents, buildRevisionEvents, buildRevisionHiddenEvents } from "@refract-org/analyzers";
import type { EvidenceEvent, Revision, SourceAttribution } from "@refract-org/evidence-graph";
import { createEventIdentity } from "@refract-org/evidence-graph";
import type { AuthConfig } from "@refract-org/ingestion";
import { emitRunEvent, MediaWikiClient } from "@refract-org/ingestion";
import { attributionFor, attributionLines } from "../attribution.js";
import type { HistoryCoverage } from "../coverage.js";
import { contiguousRevisionGroups, describeCoverage, formatCoverage, hiddenAndPassed } from "../coverage.js";
import { onboardingPageTitle, onboardingRevisions } from "../onboarding-sample.js";
import { plural } from "../plural.js";
import { REFRACT_VERSION } from "../version.js";
import { fetchVisibilityLog } from "./analyze-helpers.js";
import { recheckStored } from "./recheck-stored.js";

export interface ReviewSource {
  kind: "mediawiki" | "fictional_sample";
  key: string;
  apiUrl: string;
  pageTitle: string;
  pageId: number;
}
export interface ReviewEntry extends EvidenceEvent {
  source: ReviewSource;
  entryId: string;
  revisionLinks: { before: string; after: string; diff: string };
}
export interface ReviewPage {
  source: ReviewSource;
  reviewedRevisionId: number | null;
  baselineRevisionId: number | null;
  fetchedRevisionId: number | null;
  latestRevisionId: number | null;
  status: "baseline_required" | "pending" | "no_changes" | "incomplete" | "error";
  coverage: HistoryCoverage;
  inputRevisions: Revision[];
  entries: ReviewEntry[];
  /** Where the entries' text came from and its license, when known. Absent for the fictional sample. */
  attribution?: SourceAttribution;
  error?: string;
}
export interface ReviewReport {
  format: "refract-review/v1";
  analyzerVersion: string;
  depth: "detailed";
  scope: "article_revisions";
  reportId: string;
  pages: ReviewPage[];
}
interface SourceState {
  reviewedRevisionId: number | null;
  fetchedRevisionId: number | null;
  baselineRevisionId: number | null;
  pendingRevisions: Revision[];
}
interface ReviewState {
  format: "refract-review-state/v1";
  sources: Record<string, SourceState>;
}
export interface ReviewOptions {
  stateDir?: string;
  apiUrl?: string;
  auth?: AuthConfig;
  from?: number;
  limit?: number;
  sample?: boolean;
}
export interface ReviewFilters {
  eventTypes?: string[];
  section?: string;
  text?: string;
}
const DEFAULT_STATE_DIR = join(homedir(), ".refract", "review");
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function atomicWrite(path: string, value: unknown): void {
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}
async function withReviewLock<T>(dir: string, action: () => Promise<T>): Promise<T> {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = join(dir, ".lock");
  try {
    mkdirSync(lock);
  } catch {
    throw new Error(
      `Another review may be running: ${lock} exists. Wait for it to finish. If an earlier run was interrupted, make sure no review is running, then delete that directory.`,
    );
  }
  try {
    return await action();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}
function readState(dir: string): ReviewState {
  const path = join(dir, "state.json");
  if (!existsSync(path)) return { format: "refract-review-state/v1", sources: {} };
  const state = JSON.parse(readFileSync(path, "utf8")) as ReviewState;
  if (state.format !== "refract-review-state/v1" || !state.sources)
    throw new Error(`This version of Refract can't read ${path}. Use a different --state-dir to start fresh.`);
  return state;
}
function sourceFor(title: string, apiUrl?: string): ReviewSource {
  const url = new URL(apiUrl ?? "https://en.wikipedia.org/w/api.php");
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error("The API address must start with http:// or https://, with no username, password, ? or # in it.");
  }
  const canonical = url.href;
  return { kind: "mediawiki", key: hash([canonical, title]), apiUrl: canonical, pageTitle: title, pageId: 0 };
}
export function revisionLinks(apiUrl: string, from: number, to: number): ReviewEntry["revisionLinks"] {
  const make = (params: Record<string, string>) => {
    const url = new URL(apiUrl);
    url.pathname = url.pathname.replace(/[^/]+$/, "index.php");
    url.search = new URLSearchParams(params).toString();
    return url.href;
  };
  return {
    before: make({ oldid: String(from) }),
    after: make({ oldid: String(to) }),
    diff: make({ oldid: String(from), diff: String(to) }),
  };
}

export async function observeReview(titles: string[], options: ReviewOptions = {}): Promise<ReviewReport> {
  const dir = options.stateDir ?? DEFAULT_STATE_DIR;
  const limit = options.limit ?? 200;
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("--limit must be a whole number, 1 or more.");
  if (options.from !== undefined && (!Number.isSafeInteger(options.from) || options.from < 1))
    throw new Error("--from must be a revision ID, such as 71593043.");
  if (options.sample && (titles.length || options.apiUrl || options.auth))
    throw new Error("--sample has its own made-up page, so leave out page titles, --api, and sign-in options.");
  const unique = options.sample ? [onboardingPageTitle] : [...new Set(titles.map((t) => t.trim()).filter(Boolean))];
  if (!unique.length) throw new Error("Give a page title, or a --pages-file with at least one title in it.");
  return withReviewLock(dir, async () => {
    const state = readState(dir);
    const pages: ReviewPage[] = [];
    // The state holds every source's pending revisions with their text. It was written whole
    // after each page, so a run over 30 pages wrote all 30 pages' text 30 times, changed or not.
    // It is written once, when the pages are done or a later page throws, and only if a source's
    // saved state differs from what was read.
    let stateChanged = false;
    try {
      for (const title of unique) {
        const source = sourceFor(title, options.sample ? "https://example.org/w/api.php" : options.apiUrl);
        if (options.sample) {
          source.kind = "fictional_sample";
          source.key = hash([source.apiUrl, title, source.kind]);
        }
        const prior = state.sources[source.key];
        const reviewed = prior?.reviewedRevisionId ?? null;
        const baseline = reviewed ?? options.from ?? prior?.baselineRevisionId ?? null;
        if (reviewed !== null && options.from !== undefined && options.from !== reviewed) {
          throw new Error(
            `You've already reviewed "${title}" up to revision ${reviewed}, so --from can't change where it starts. To look at another range, use a different --state-dir.`,
          );
        }
        const page: ReviewPage = {
          source,
          reviewedRevisionId: reviewed,
          baselineRevisionId: baseline,
          fetchedRevisionId: prior?.fetchedRevisionId ?? null,
          latestRevisionId: null,
          status: "error",
          coverage: describeCoverage([]),
          inputRevisions: [],
          entries: [],
        };
        emitRunEvent({ type: "page_start", page: title });
        try {
          const client = new MediaWikiClient({ apiUrl: source.apiUrl, auth: options.auth });
          const sample = onboardingRevisions.map((r) => ({ ...r, parentId: r.revId - 1, contentAvailable: true }));
          const heads = options.sample
            ? [sample.at(-1)]
            : await client.fetchRevisions(title, { direction: "older", limit: 1 });
          const head = heads[0];
          if (!head) throw new Error("No visible revisions found for this page.");
          source.pageId = head.pageId;
          page.latestRevisionId = head.revId;
          let revisions: Revision[];
          if (baseline === null) revisions = [head];
          else {
            let pending = prior?.baselineRevisionId === baseline ? prior.pendingRevisions : [];
            // Text kept since an earlier run is shown again only as far as the wiki still shows it. A
            // lone baseline is read again below in any case.
            if (pending.length > 1 && !options.sample) {
              const recheck = await recheckStored(client, title, pending);
              pending = recheck.current ? recheck.revisions : [];
            }
            const pendingEnd = pending.at(-1);
            const reusable =
              !!pendingEnd &&
              pending.length &&
              pending[0].revId === baseline &&
              pending.every((r) => r.contentAvailable !== false || r.hidden?.includes("text")) &&
              describeCoverage(pending).missingRevisionIds.length === 0 &&
              pending.slice(1).every((r) => r.parentId !== undefined) &&
              pendingEnd.revId <= head.revId;
            const start = reusable && pendingEnd ? pendingEnd.revId : baseline;
            const delta =
              start === head.revId
                ? [head]
                : options.sample
                  ? sample.filter((r) => r.revId >= start && r.revId <= head.revId).slice(0, limit + 1)
                  : await client.fetchRevisions(title, {
                      direction: "newer",
                      startRevId: start,
                      endRevId: head.revId,
                      limit: limit + 1,
                    });
            const byId = new Map<number, Revision>();
            if (reusable) for (const r of pending) byId.set(r.revId, r);
            for (const r of delta) byId.set(r.revId, r);
            revisions = [...byId.values()].sort((a, b) => a.revId - b.revId);
          }
          const last = revisions.at(-1);
          page.inputRevisions = revisions;
          if (!options.sample) page.attribution = attributionFor(head.pageTitle, source.apiUrl);
          page.fetchedRevisionId = last?.revId ?? null;
          const truncated = !!last && last.revId !== head.revId;
          const passed = hiddenAndPassed(revisions);
          page.coverage = describeCoverage(
            revisions,
            { fromRevisionId: baseline ?? head.revId, toRevisionId: head.revId },
            truncated,
            passed,
          );
          const unknown = revisions.slice(1).some((r) => r.parentId === undefined);
          if (baseline === null && head.contentAvailable !== false) {
            page.coverage.status = "complete";
            page.coverage.notes = ["Initial baseline only. Earlier history has not been reviewed."];
            page.status = "baseline_required";
          } else if (page.coverage.status === "partial" || unknown || !last) page.status = "incomplete";
          else if (revisions.length === 1 && revisions[0].revId === baseline && baseline === head.revId) {
            page.coverage.status = "complete";
            page.coverage.notes = ["The source is still at the selected baseline; there are no newer revisions."];
            page.status = "no_changes";
          } else page.status = "pending";
          // All filters are a view over a saved, unfiltered report.
          // The log is read only when a revision in hand is marked hidden: a review covers those alone.
          const log = revisions.some((r) => r.hidden) ? await fetchVisibilityLog(client, title) : [];
          const events = annotateEvents([
            ...contiguousRevisionGroups(revisions, passed).flatMap((group) =>
              buildRevisionEvents(group, { depth: "detailed" }),
            ),
            ...buildRevisionHiddenEvents(revisions, log),
          ]);
          const entries = new Map<string, ReviewEntry>();
          for (const event of events) {
            const observationId = event.eventId ?? createEventIdentity(event);
            const entryId = hash([source.key, observationId]);
            entries.set(entryId, {
              ...event,
              eventId: observationId,
              entryId,
              source,
              revisionLinks: revisionLinks(source.apiUrl, event.fromRevisionId, event.toRevisionId),
            });
          }
          page.entries = [...entries.values()];
          if (page.status === "pending" && !page.entries.length) page.status = "no_changes";
          const next = {
            reviewedRevisionId: reviewed,
            fetchedRevisionId: page.fetchedRevisionId,
            baselineRevisionId: baseline,
            pendingRevisions: revisions,
          };
          if (!prior || JSON.stringify(prior) !== JSON.stringify(next)) stateChanged = true;
          state.sources[source.key] = next;
          emitRunEvent({
            type: "page_done",
            page: title,
            revisions: page.inputRevisions.length,
            events: page.entries.length,
          });
        } catch (error) {
          page.status = "error";
          page.error = (error as Error).message;
          emitRunEvent({ type: "page_error", page: title, error: page.error });
        }
        pages.push(page);
      }
    } finally {
      if (stateChanged) atomicWrite(join(dir, "state.json"), state);
    }
    const data = {
      format: "refract-review/v1" as const,
      analyzerVersion: REFRACT_VERSION,
      depth: "detailed" as const,
      scope: "article_revisions" as const,
      pages,
    };
    const report: ReviewReport = { ...data, reportId: hash(data) };
    mkdirSync(join(dir, "reports"), { recursive: true, mode: 0o700 });
    atomicWrite(join(dir, "reports", `${report.reportId}.json`), report);
    return report;
  });
}

/** Whether `acknowledgeReview` accepts this report: every page fetched with complete coverage. */
export function isAcknowledgeable(report: ReviewReport): boolean {
  return (
    report.pages.length > 0 &&
    report.pages.every(
      (p) =>
        p.coverage.status === "complete" &&
        p.status !== "error" &&
        p.status !== "incomplete" &&
        p.fetchedRevisionId !== null,
    )
  );
}

/** The command a person runs to acknowledge a report after inspecting it. */
export function acknowledgeCommand(reportId: string, stateDir?: string): string {
  const dir = stateDir ? ` --state-dir '${stateDir.replaceAll("'", "'\"'\"'")}'` : "";
  return `refract review${dir} --ack ${reportId}`;
}

export async function acknowledgeReview(reportId: string, stateDir = DEFAULT_STATE_DIR): Promise<void> {
  if (!/^[a-f0-9]{64}$/.test(reportId))
    throw new Error("--ack takes the 64-character report ID shown at the top of the report.");
  return withReviewLock(stateDir, async () => {
    const report = JSON.parse(readFileSync(join(stateDir, "reports", `${reportId}.json`), "utf8")) as ReviewReport;
    const { reportId: storedId, ...data } = report;
    if (report.format !== "refract-review/v1" || storedId !== reportId || hash(data) !== reportId)
      throw new Error(
        "This saved report was changed after it was written, so it can't be marked reviewed. Run the review again to get a new one.",
      );
    if (!isAcknowledgeable(report)) {
      throw new Error(
        "This report is incomplete, so it can't be marked reviewed. Run the review again until it's complete, then read that report.",
      );
    }
    const state = readState(stateDir);
    for (const page of report.pages) {
      const current = state.sources[page.source.key];
      if (!current)
        throw new Error(
          `There's no saved progress for "${page.source.pageTitle}" in this --state-dir. Run the review again.`,
        );
      if (current.reviewedRevisionId === page.fetchedRevisionId) continue;
      if (current.reviewedRevisionId !== page.reviewedRevisionId)
        throw new Error(
          `This report is out of date: "${page.source.pageTitle}" has been marked reviewed since it was made. Run the review again to get a current one.`,
        );
      const end = page.fetchedRevisionId;
      if (end === null)
        throw new Error(
          `This report doesn't say how far it read "${page.source.pageTitle}", so it can't be marked reviewed. Run the review again.`,
        );
      const newerPending = current.pendingRevisions.filter((r) => r.revId >= end);
      const savedEnd = page.inputRevisions.find((r) => r.revId === end);
      current.reviewedRevisionId = end;
      current.baselineRevisionId = end;
      current.pendingRevisions =
        newerPending.length && newerPending[0].revId === end ? newerPending : savedEnd ? [savedEnd] : [];
    }
    atomicWrite(join(stateDir, "state.json"), state);
  });
}

export function filterReviewEntries(entries: ReviewEntry[], filters: ReviewFilters = {}): ReviewEntry[] {
  return entries.filter(
    (e) =>
      (!filters.eventTypes?.length || filters.eventTypes.includes(e.eventType)) &&
      (!filters.section || e.section === filters.section) &&
      (!filters.text || `${e.before}\n${e.after}`.toLowerCase().includes(filters.text.toLowerCase())),
  );
}

/** A hiding has no text to show before or after, only what was hidden, when and why. */
function renderHiding(entry: ReviewEntry, quote: (value: string) => string): string[] {
  const fact = (name: string) => entry.deterministicFacts.find((f) => f.fact === name)?.detail ?? "unknown";
  const parts = /fields=(\S+) current=(\S+)/.exec(fact("revision_hidden"));
  const names = (list = "") =>
    list.replaceAll(",", ", ").replace("editor", "editor name").replace("summary", "edit summary");
  return [
    `### revision_hidden — revision ${entry.toRevisionId}`,
    "",
    `An administrator hid: ${names(parts?.[1])}. Hidden now: ${names(parts?.[2])}.`,
    "",
    `Date: ${fact("hiding_date")}. Reason:`,
    "",
    quote(fact("hiding_reason")),
    "",
    `Edit made: ${fact("revision_timestamp")} · [Revision](${entry.revisionLinks.after})`,
    "",
  ];
}
export function renderReview(report: ReviewReport, filters: ReviewFilters = {}, stateDir?: string): string {
  const lines = [
    "# Page changes to review",
    "",
    `Report: ${report.reportId}`,
    `Made with Refract ${report.analyzerVersion}. Covers edits to the article, not its talk page.`,
    "",
  ];
  const quote = (value: string) => {
    const backticks = value.match(/`+/g) ?? [];
    const fence = "`".repeat(Math.max(3, ...backticks.map((run) => run.length + 1)));
    return `${fence}text\n${value}\n${fence}`;
  };
  let hidden = 0;
  for (const page of report.pages) {
    const entries = filterReviewEntries(page.entries, filters);
    lines.push(
      `## ${page.source.pageTitle}`,
      "",
      `Status: ${page.status}. Last reviewed revision: ${page.reviewedRevisionId ?? "none"}. Read up to: ${page.fetchedRevisionId ?? "none"}. Latest: ${page.latestRevisionId ?? "unknown"}.`,
      "",
      formatCoverage(page.coverage),
      "",
    );
    if (page.error) lines.push(`Couldn't read this page: ${page.error}`, "");
    if (page.source.kind === "fictional_sample")
      lines.push(
        "This is a made-up sample, so its dates, revision numbers, and links aren't real. The full text of each revision is under inputRevisions in the saved JSON report.",
        "",
      );
    if (page.latestRevisionId && page.source.kind !== "fictional_sample")
      lines.push(
        `[See the latest revision](${revisionLinks(page.source.apiUrl, page.latestRevisionId, page.latestRevisionId).after})`,
        "",
      );
    const filteredOut = page.entries.length - entries.length;
    hidden += filteredOut;
    if (page.entries.length)
      lines.push(
        `${plural(entries.length, "change")} shown${filteredOut ? `, ${filteredOut} hidden by your filters` : ""}.`,
        "",
      );
    for (const entry of entries) {
      if (entry.eventType === "revision_hidden") {
        lines.push(...renderHiding(entry, quote));
        continue;
      }
      lines.push(
        `### ${entry.eventType} — ${entry.section || "Lead"}`,
        "",
        page.source.kind === "fictional_sample"
          ? `${entry.timestamp} · sample revisions ${entry.fromRevisionId} → ${entry.toRevisionId}`
          : `${entry.timestamp} · [Before](${entry.revisionLinks.before}) · [After](${entry.revisionLinks.after}) · [Diff](${entry.revisionLinks.diff})`,
        "",
        "Before:",
        "",
        quote(entry.before || "(empty)"),
        "",
        "After:",
        "",
        quote(entry.after || "(empty)"),
        "",
      );
    }
    if (page.attribution) lines.push(...attributionLines(page.attribution), "");
    if (!page.entries.length && page.status === "no_changes")
      lines.push("Refract found no changes to report in these revisions.", "");
  }
  if (report.pages.every((p) => p.coverage.status === "complete"))
    lines.push(
      `Once you've read the full report, mark it reviewed: ${acknowledgeCommand(report.reportId, stateDir)}`,
      "",
      ...(hidden ? [`That covers everything in the report, including the ${hidden} hidden by your filters.`, ""] : []),
    );
  else
    lines.push(
      "This review isn't complete, so you can't mark it reviewed yet. Run the same command again to pick up where it stopped.",
      "",
    );
  return lines.join("\n");
}
