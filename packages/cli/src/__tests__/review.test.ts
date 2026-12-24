import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Revision } from "@refract-org/evidence-graph";
import { MediaWikiClient, type RevisionMetadata, type VisibilityLogEvent } from "@refract-org/ingestion";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { acknowledgeReview, observeReview, renderReview } from "../commands/review.js";

const API = "https://wiki.example/w/api.php";
const text = "Rivergate Library is open until six every weekday throughout the year.";
function rev(id: number, content = text): Revision {
  return {
    revId: id,
    parentId: id - 1,
    contentAvailable: true,
    pageId: 1,
    pageTitle: "Library",
    timestamp: `2025-01-0${id}T00:00:00Z`,
    content,
    comment: "",
    size: content.length,
    minor: false,
  };
}
let dir: string;
let history: Revision[];
let log: VisibilityLogEvent[];
let fetch: MockInstance<MediaWikiClient["fetchRevisions"]>;
const options = () => ({ stateDir: dir, apiUrl: API });
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "refract-review-"));
  log = [];
  history = [rev(1), rev(2, text.replace("six", "eight"))];
  fetch = vi.spyOn(MediaWikiClient.prototype, "fetchRevisions").mockImplementation(async (_title, opts) => {
    const selected = history.filter(
      (r) => (!opts?.startRevId || r.revId >= opts.startRevId) && (!opts?.endRevId || r.revId <= opts.endRevId),
    );
    if (opts?.direction === "older") selected.reverse();
    return selected.slice(0, opts?.limit);
  });
  vi.spyOn(MediaWikiClient.prototype, "fetchRevisionMetadata").mockImplementation(async (_title, opts) =>
    history
      .filter((r) => r.revId >= (opts?.startRevId ?? 0) && r.revId <= (opts?.endRevId ?? Number.POSITIVE_INFINITY))
      .map(({ content: _content, contentAvailable: _available, ...metadata }) => metadata as RevisionMetadata),
  );
  vi.spyOn(MediaWikiClient.prototype, "fetchVisibilityLogs").mockImplementation(async () => log);
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});
const observe = (extra = {}) => observeReview(["Library"], { ...options(), ...extra });
const state = () => JSON.parse(readFileSync(join(dir, "state.json"), "utf8"));

describe("source review", () => {
  it("supports an offline review and acknowledgment using the fictional history", async () => {
    fetch.mockRejectedValue(new Error("offline"));
    const report = await observeReview([], { stateDir: dir, sample: true, from: 1 });
    expect(report.pages[0].source.kind).toBe("fictional_sample");
    expect(report.pages[0].entries.some((e) => e.eventType === "citation_removed")).toBe(true);
    expect(renderReview(report)).toContain("made-up sample");
    expect(renderReview(report)).toContain("```text\n<ref>");
    expect(renderReview(report)).not.toContain("[Diff](");
    await acknowledgeReview(report.reportId, dir);
    expect((await observeReview([], { stateDir: dir, sample: true })).pages[0].status).toBe("no_changes");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("requires explicit acknowledgment to establish the first reviewed baseline", async () => {
    const report = await observe();
    expect(report.pages[0].status).toBe("baseline_required");
    expect(Object.values(state().sources)[0]).toMatchObject({ reviewedRevisionId: null, fetchedRevisionId: 2 });
    fetch.mockClear();
    await acknowledgeReview(report.reportId, dir);
    expect(fetch).not.toHaveBeenCalled();
    expect(Object.values(state().sources)[0]).toMatchObject({ reviewedRevisionId: 2 });
  });
  it("retains pending changes across repeated observations until the report is acknowledged", async () => {
    const report = await observe({ from: 1 });
    const again = await observe();
    expect(again.reportId).toBe(report.reportId);
    const ids = again.pages[0].entries.map((e) => e.eventId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(again.pages[0].entries.some((e) => e.eventType === "sentence_modified")).toBe(true);
    await acknowledgeReview(report.reportId, dir);
    expect((await observe()).pages[0].status).toBe("no_changes");
  });
  it("acknowledges only the saved end, leaving later edits pending", async () => {
    const report = await observe({ from: 1 });
    history.push(rev(3, "Rivergate Library is closed for renovation throughout the year."));
    await acknowledgeReview(report.reportId, dir);
    const next = await observe();
    expect(next.pages[0].reviewedRevisionId).toBe(2);
    expect(next.pages[0].entries.every((e) => e.fromRevisionId >= 2)).toBe(true);
  });
  it("blocks concurrent state writers and retains the prior checkpoint", async () => {
    await observe({ from: 1 });
    const before = readFileSync(join(dir, "state.json"), "utf8");
    mkdirSync(join(dir, ".lock"));
    await expect(observe()).rejects.toThrow(/another review may be running.*\.lock/i);
    expect(readFileSync(join(dir, "state.json"), "utf8")).toBe(before);
  });
  it("does not acknowledge history whose parent continuity is unverified", async () => {
    delete history[1].parentId;
    const report = await observe({ from: 1 });
    expect(report.pages[0].status).toBe("incomplete");
    await expect(acknowledgeReview(report.reportId, dir)).rejects.toThrow(/incomplete/i);
  });
  it("keeps page checkpoints when another page in the watchlist fails", async () => {
    fetch.mockImplementation(async (title, opts) => {
      if (title === "Missing") throw new Error("Unavailable source");
      return opts?.direction === "older" ? history.slice(-1) : history;
    });
    const first = await observeReview(["Library", "Missing"], { ...options(), from: 1 });
    expect(first.pages.map((p) => p.status)).toEqual(["pending", "error"]);
    await expect(acknowledgeReview(first.reportId, dir)).rejects.toThrow(/incomplete/i);
    expect((await observe()).pages[0].entries).toEqual(first.pages[0].entries);
  });

  it("reports gaps and refuses to acknowledge incomplete history", async () => {
    history = [rev(1), rev(3)];
    const report = await observe({ from: 1 });
    expect(report.pages[0].coverage.missingRevisionIds).toContain(2);
    expect(report.pages[0].entries).toEqual([]);
    await expect(acknowledgeReview(report.reportId, dir)).rejects.toThrow(/incomplete/i);
  });
  it("resumes a limited fetch without losing transitions at the cursor", async () => {
    history.push(rev(3, text.replace("six", "nine")), rev(4, text.replace("six", "ten")));
    const first = await observe({ from: 1, limit: 1 });
    expect(first.pages[0].coverage.truncated).toBe(true);
    const second = await observe({ limit: 1 });
    expect(second.pages[0].fetchedRevisionId).toBe(3);
    const third = await observe({ limit: 1 });
    expect(third.pages[0].coverage.status).toBe("complete");
    expect(third.pages[0].entries.some((e) => e.fromRevisionId === 2 && e.toRevisionId === 3)).toBe(true);
    await acknowledgeReview(third.reportId, dir);
  });
  it("includes review context and source links with full changed text", async () => {
    const report = await observe({ from: 1 });
    const rendered = renderReview(report, { eventTypes: ["sentence_modified"] });
    expect(rendered).toContain("Before");
    expect(rendered).toContain(text);
    expect(rendered).toContain("oldid=1");
    expect(rendered).toContain("diff=2");
    expect(rendered).toContain("hidden by your filters");
    expect(rendered).toMatch(/covers everything in the report, including the \d+ hidden/);
    expect(report.pages[0].entries[0]).toMatchObject({ source: { apiUrl: API, pageTitle: "Library", pageId: 1 } });
  });
  it("does not overwrite good pending inputs when a fetch fails", async () => {
    const report = await observe({ from: 1 });
    fetch.mockRejectedValueOnce(new Error("network unavailable"));
    const failed = await observe();
    expect(failed.pages[0].status).toBe("error");
    await expect(acknowledgeReview(failed.reportId, dir)).rejects.toThrow(/incomplete/i);
    await acknowledgeReview(report.reportId, dir);
    expect((await observe()).pages[0].reviewedRevisionId).toBe(2);
  });
  it("isolates the same title and revision IDs on different wikis", async () => {
    const first = await observe({ from: 1 });
    const other = await observe({ apiUrl: "https://other.example/api.php", from: 1 });
    expect(first.pages[0].source.key).not.toBe(other.pages[0].source.key);
    expect(first.pages[0].entries[0].entryId).not.toBe(other.pages[0].entries[0].entryId);
    expect(first.pages[0].entries[0].eventId).toBe(other.pages[0].entries[0].eventId);
    expect(Object.keys(state().sources)).toHaveLength(2);
  });
  it("refuses stale acknowledgments instead of rewinding the reviewed cursor", async () => {
    const old = await observe({ from: 1 });
    history.push(rev(3, text.replace("six", "nine")));
    const latest = await observe();
    await acknowledgeReview(latest.reportId, dir);
    await expect(acknowledgeReview(old.reportId, dir)).rejects.toThrow(/out of date/i);
    await acknowledgeReview(latest.reportId, dir); // idempotent
  });
  it("does not silently accept a modified report file", async () => {
    const report = await observe({ from: 1 });
    const path = join(dir, "reports", `${report.reportId}.json`);
    const changed = JSON.parse(readFileSync(path, "utf8"));
    changed.pages[0].fetchedRevisionId = 900;
    writeFileSync(path, JSON.stringify(changed));
    await expect(acknowledgeReview(report.reportId, dir)).rejects.toThrow(/changed after it was written/i);
  });
  it("reports unavailable content without treating it as a text removal", async () => {
    history[1].contentAvailable = false;
    history[1].content = "";
    const report = await observe({ from: 1 });
    expect(report.pages[0].status).toBe("incomplete");
    expect(report.pages[0].entries).toEqual([]);
  });
  it("stops showing pending text that is hidden before it is reviewed, and records the hiding", async () => {
    history.push(rev(3, "Rivergate Library is run by a person whose home address is here for all to read."), rev(4));
    const before = await observe({ from: 1 });
    expect(JSON.stringify(before)).toContain("home address");
    expect(JSON.stringify(state())).toContain("home address");

    history[2] = { ...history[2], content: "", contentAvailable: false, hidden: ["text"] };
    log = [
      {
        logId: 9,
        timestamp: "2025-01-06T00:00:00Z",
        reason: "Personal information",
        revisionIds: [3],
        before: [],
        after: ["text"],
      },
    ];
    const after = await observe();

    expect(JSON.stringify(after)).not.toContain("home address");
    expect(JSON.stringify(state())).not.toContain("home address");
    expect(after.pages[0].coverage.unavailableRevisionIds).toEqual([3]);
    const hidings = after.pages[0].entries.filter((e) => e.eventType === "revision_hidden");
    expect(hidings).toHaveLength(1);
    expect(hidings[0]).toMatchObject({ toRevisionId: 3, timestamp: "2025-01-06T00:00:00Z", before: "", after: "" });
  });
  describe("with a revision whose text an administrator hid", () => {
    const hide = (id: number) => {
      const at = history.findIndex((r) => r.revId === id);
      history[at] = { ...history[at], content: "", contentAvailable: false, hidden: ["text"] };
      log.push({
        logId: 90 + id,
        timestamp: "2025-01-09T00:00:00Z",
        reason: "Personal information",
        revisionIds: [id],
        before: [],
        after: ["text"],
      });
    };
    const spans = (page: { entries: Array<{ fromRevisionId: number; toRevisionId: number; eventType: string }> }) => [
      ...new Set(
        page.entries
          .filter((e) => e.eventType !== "revision_hidden")
          .map((e) => `${e.fromRevisionId}-${e.toRevisionId}`),
      ),
    ];

    it("completes a review hidden partway, showing the hiding and what changed around it", async () => {
      history.push(
        rev(3, "A person's home address is written here for all to read."),
        rev(4, text.replace("six", "ten")),
      );
      await observe({ from: 1 });
      hide(3);
      const report = await observe();
      const [page] = report.pages;
      expect(page.status).toBe("pending");
      expect(page.coverage).toMatchObject({ status: "complete", missingRevisionIds: [], unavailableRevisionIds: [3] });
      expect(page.coverage.notes.join(" ")).toContain("Administrators hid the text of revision 3;");
      // Revision 4 changed the page from what 2 said, and nobody would see it if 3 broke the comparison.
      expect(spans(page)).toEqual(["1-2", "2-4"]);

      const rendered = renderReview(report);
      expect(rendered).toContain("### revision_hidden — revision 3");
      expect(rendered).toContain("An administrator hid: text. Hidden now: text.");
      expect(rendered).toContain("Date: 2025-01-09T00:00:00Z. Reason:\n\n```text\nPersonal information\n```");
      expect(rendered).toContain(`--ack ${report.reportId}`);
      expect(rendered).not.toContain("home address");

      await acknowledgeReview(report.reportId, dir);
      expect((await observe()).pages[0]).toMatchObject({ status: "no_changes", reviewedRevisionId: 4 });
    });

    it("completes a review whose starting revision was hidden after it was acknowledged, and says what is lost", async () => {
      await acknowledgeReview((await observe({ from: 1 })).reportId, dir);
      history.push(rev(3, text.replace("six", "nine")), rev(4, text.replace("six", "ten")));
      hide(2);
      const report = await observe();
      expect(report.pages[0]).toMatchObject({ status: "pending", coverage: { status: "complete" } });
      expect(spans(report.pages[0])).toEqual(["3-4"]);
      expect(renderReview(report)).toContain("what changed between it and revision 3 cannot be shown");
      await acknowledgeReview(report.reportId, dir);
      expect((await observe()).pages[0]).toMatchObject({ status: "no_changes", reviewedRevisionId: 4 });
    });

    it("resumes a limited fetch past it instead of starting over", async () => {
      history.push(rev(3), rev(4, text.replace("six", "nine")), rev(5, text.replace("six", "ten")));
      hide(3);
      const fetched = [];
      for (let run = 0; run < 4; run++) {
        const [page] = (await observe({ ...(run === 0 ? { from: 1 } : {}), limit: 1 })).pages;
        fetched.push([page.fetchedRevisionId, page.coverage.status]);
      }
      expect(fetched).toEqual([
        [2, "partial"],
        [3, "partial"],
        [4, "partial"],
        [5, "complete"],
      ]);
    });

    it("stays incomplete while the hidden revision is the last one", async () => {
      history.push(rev(3));
      hide(3);
      const report = await observe({ from: 1 });
      expect(report.pages[0].status).toBe("incomplete");
      await expect(acknowledgeReview(report.reportId, dir)).rejects.toThrow(/incomplete/i);
    });

    it("stays incomplete when another revision is unreadable or missing for any other reason", async () => {
      history.push(rev(3), rev(4), rev(5));
      hide(3);
      history[1] = { ...history[1], content: "", contentAvailable: false };
      const unreadable = await observe({ from: 1 });
      expect(unreadable.pages[0].status).toBe("incomplete");
      expect(unreadable.pages[0].coverage.unavailableRevisionIds).toEqual([2, 3]);
      await expect(acknowledgeReview(unreadable.reportId, dir)).rejects.toThrow(/incomplete/i);

      history[1] = rev(2);
      history.splice(3, 1);
      const missing = await observe();
      expect(missing.pages[0].status).toBe("incomplete");
      expect(missing.pages[0].coverage.missingRevisionIds).toEqual([4]);
      expect(spans(missing.pages[0])).not.toContain("2-5");
    });

    it("stays incomplete when only the summary is hidden and the text could not be read", async () => {
      history.push(rev(3), rev(4));
      history[2] = { ...history[2], content: "", contentAvailable: false, hidden: ["summary"] };
      expect((await observe({ from: 1 })).pages[0].status).toBe("incomplete");
    });
  });
  it("credits each page, without claiming a license it does not know", async () => {
    const report = await observe({ from: 1 });
    expect(report.pages[0].attribution).toMatchObject({
      pageTitle: "Library",
      url: "https://wiki.example/w/index.php?title=Library",
    });
    expect(report.pages[0].attribution?.license).toBeUndefined();
    expect(renderReview(report)).toContain("Its license is not known to Refract");
    const sample = await observeReview([], { stateDir: join(dir, "sample"), sample: true, from: 1 });
    expect(sample.pages[0].attribution).toBeUndefined();
  });
  it("writes the state once a run, and not at all when no source changed", async () => {
    const titles = ["Library", "Museum", "Archive"];
    const written = () => statSync(join(dir, "state.json")).ino;
    await observeReview(titles, { ...options(), from: 1 });
    expect(Object.keys(state().sources)).toHaveLength(3);
    // A rewrite renames a new file into place, so the inode says whether one happened.
    const first = written();
    const before = readFileSync(join(dir, "state.json"), "utf8");
    await observeReview(titles, options());
    expect(written()).toBe(first);
    expect(readFileSync(join(dir, "state.json"), "utf8")).toBe(before);
    // A new revision is new pending text for every page here, and one write holds all three.
    history.push(rev(3, text.replace("six", "nine")));
    await observeReview(titles, options());
    expect(written()).not.toBe(first);
    expect(Object.values(state().sources).map((s) => (s as { fetchedRevisionId: number }).fetchedRevisionId)).toEqual([
      3, 3, 3,
    ]);
  });
  it("keeps what earlier pages fetched when a later page stops the run", async () => {
    await observeReview(["Museum"], { ...options(), from: 1 });
    const museum = await observeReview(["Museum"], options());
    await acknowledgeReview(museum.reportId, dir);
    history.push(rev(3, text.replace("six", "nine")));
    // Library is fetched and saved; Museum's acknowledged baseline then refuses --from.
    await expect(observeReview(["Library", "Museum"], { ...options(), from: 1 })).rejects.toThrow(
      /--from can't change where it starts/,
    );
    const saved = Object.values(state().sources) as Array<{ fetchedRevisionId: number; pendingRevisions: unknown[] }>;
    expect(saved).toHaveLength(2);
    expect(saved.some((s) => s.fetchedRevisionId === 3 && s.pendingRevisions.length === 3)).toBe(true);
  });
});
