import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emitRunEvent, type RunEvent } from "@refract-org/ingestion";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { forEachPage } from "../commands/batch.js";
import { withProgressNotifications } from "../commands/mcp.js";
import {
  formatRunEvent,
  progressFormatFrom,
  type RunReceipt,
  receiptPath,
  redactArgv,
  startRunObservation,
} from "../run-observer.js";

const AT = "2026-12-16T00:00:00.000Z";

function fakeStderr() {
  const lines: string[] = [];
  return { lines, write: (text: string) => lines.push(text) };
}

function readReceipt(path: string): RunReceipt {
  return JSON.parse(readFileSync(path, "utf-8")) as RunReceipt;
}

describe("formatRunEvent", () => {
  it("gives a line for each step a person would want to see", () => {
    const lines = (
      [
        { type: "page_start", page: "Bitcoin" },
        { type: "revisions", page: "Bitcoin", fetched: 50, total: 150, more: true },
        { type: "revisions", page: "Bitcoin", fetched: 12, total: 162, more: false },
        { type: "cache_hit", page: "Bitcoin", revisions: 1 },
        { type: "request", host: "en.wikipedia.org", queuedMs: 2400 },
        { type: "retry", host: "en.wikipedia.org", attempt: 2, maxAttempts: 3, reason: "status 429", waitMs: 5000 },
        { type: "page_done", page: "Bitcoin", revisions: 162, events: 40 },
        { type: "page_error", page: "Ether", error: "MediaWiki API error: 500" },
      ] as const
    ).map((e) => formatRunEvent({ ...e, at: AT } as RunEvent));
    expect(lines).toEqual([
      "Bitcoin: started",
      "Bitcoin: +50 revisions (150 so far, more to fetch)",
      "Bitcoin: +12 revisions (162 so far, done)",
      "Bitcoin: 1 revision from the cache",
      "waited 2.4s to stay within the rate limit (en.wikipedia.org)",
      "retrying a request to en.wikipedia.org (attempt 2/3, status 429, wait 5.0s)",
      "Bitcoin: done (162 revisions, 40 events)",
      "Ether: failed: MediaWiki API error: 500",
    ]);
  });

  it("gives no line for a request that went out on time", () => {
    expect(formatRunEvent({ type: "request", host: "x", queuedMs: 100, at: AT })).toBeUndefined();
  });
});

describe("redactArgv", () => {
  it("hides credential values in both flag forms and keeps everything else", () => {
    expect(
      redactArgv(["analyze", "Page", "--api-key", "s3cret", "--api-password=hunter2", "--api-user", "me", "--json"]),
    ).toEqual(["analyze", "Page", "--api-key", "***", "--api-password=***", "--api-user", "me", "--json"]);
  });
});

describe("progressFormatFrom", () => {
  it("takes text or ndjson, in any case, and nothing else", () => {
    expect(progressFormatFrom(undefined)).toBeUndefined();
    expect(progressFormatFrom("NDJSON")).toBe("ndjson");
    expect(progressFormatFrom("text")).toBe("text");
    expect(() => progressFormatFrom("json")).toThrow(/text or ndjson/);
  });
});

describe("startRunObservation", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "refract-run-observer-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("writes a running receipt at the start, so a run that dies still leaves one", () => {
    const file = join(dir, "receipt.json");
    const run = startRunObservation({ command: "cron", argv: ["cron", "pages.txt"], receipt: file });
    const started = readReceipt(file);
    expect(started).toMatchObject({
      format: "refract-run-receipt/v1",
      runId: run.runId,
      traceId: expect.stringMatching(/^[0-9a-f]{32}$/),
      command: "cron",
      argv: ["cron", "pages.txt"],
      status: "running",
      stopReason: "running",
      endedAt: null,
      exitCode: null,
    });
    run.finish(0);
  });

  it("counts pages, revisions, requests, retries and cache hits, and says the run completed", () => {
    const file = join(dir, "receipt.json");
    const run = startRunObservation({ command: "cron", argv: [], receipt: file });
    emitRunEvent({ type: "page_start", page: "A" });
    emitRunEvent({ type: "request", host: "w", queuedMs: 1500 });
    emitRunEvent({ type: "retry", host: "w", attempt: 2, maxAttempts: 3, reason: "status 503", waitMs: 2000 });
    emitRunEvent({ type: "request", host: "w", queuedMs: 0 });
    emitRunEvent({ type: "revisions", page: "A", fetched: 50, total: 50, more: true });
    emitRunEvent({ type: "revisions", page: "A", fetched: 3, total: 53, more: false });
    emitRunEvent({ type: "page_done", page: "A", revisions: 53, events: 4 });
    // A page's end rewrites the receipt while the run is still going.
    expect(readReceipt(file)).toMatchObject({ status: "running", pages: { started: 1, done: 1 } });
    emitRunEvent({ type: "page_start", page: "B" });
    emitRunEvent({ type: "cache_hit", page: "B", revisions: 9 });
    emitRunEvent({ type: "page_error", page: "B", error: "boom" });
    run.finish(0);

    const receipt = readReceipt(file);
    expect(receipt).toMatchObject({
      status: "ok",
      exitCode: 0,
      stopReason: "completed",
      pages: { started: 2, done: 1, failed: 1, last: "B" },
      revisionsFetched: 53,
      api: { requests: 2, retries: 1, retryWaitMs: 2000, queuedMs: 1500, longQueues: 1, cacheHits: 1, cacheMisses: 0 },
      errors: [{ page: "B", message: "boom" }],
    });
    expect(receipt.endedAt).not.toBeNull();
  });

  it("stops listening once finished, and ignores a second finish", () => {
    const file = join(dir, "receipt.json");
    const run = startRunObservation({ command: "analyze", argv: [], receipt: file });
    run.finish(2);
    emitRunEvent({ type: "page_start", page: "late" });
    run.finish(0);
    expect(readReceipt(file)).toMatchObject({ status: "failed", exitCode: 2, stopReason: "nonzero_exit" });
    expect(readReceipt(file).pages.started).toBe(0);
  });

  it("records the error that ended the run", () => {
    const file = join(dir, "receipt.json");
    const run = startRunObservation({ command: "analyze", argv: [], receipt: file });
    run.fail(new Error("MediaWiki API request failed after 3 retries"));
    run.finish(1);
    expect(readReceipt(file)).toMatchObject({
      status: "failed",
      exitCode: 1,
      stopReason: "error",
      message: "MediaWiki API request failed after 3 retries",
    });
  });

  it("reads an expected nonzero exit as a result, not a failure", () => {
    const file = join(dir, "receipt.json");
    const run = startRunObservation({ command: "cron", argv: [], receipt: file });
    run.expectExit(1, "2 new events");
    run.finish(1);
    expect(readReceipt(file)).toMatchObject({
      status: "ok",
      exitCode: 1,
      stopReason: "completed",
      outcome: "2 new events",
    });
  });

  it("still reads the expected exit code as a failure when an error ended the run", () => {
    const file = join(dir, "receipt.json");
    const run = startRunObservation({ command: "cron", argv: [], receipt: file });
    run.expectExit(1, "new events");
    run.fail(new Error("page not found"));
    run.finish(1);
    expect(readReceipt(file)).toMatchObject({ status: "failed", stopReason: "error", message: "page not found" });
    expect(readReceipt(file).outcome).toBeUndefined();
  });

  it("records a signal as an interruption, whatever the exit code", () => {
    const file = join(dir, "receipt.json");
    const run = startRunObservation({ command: "watch", argv: [], receipt: file });
    run.interrupt("SIGTERM");
    run.finish(143);
    expect(readReceipt(file)).toMatchObject({
      status: "interrupted",
      exitCode: 143,
      stopReason: "signal",
      message: "stopped by SIGTERM",
    });
  });

  it("gives each run its own file in a receipt directory", () => {
    const receipts = join(dir, "receipts");
    mkdirSync(receipts);
    const first = startRunObservation({ command: "cron", argv: [], receipt: receipts });
    first.finish(0);
    const second = startRunObservation({ command: "cron", argv: [], receipt: `${join(dir, "new")}/` });
    second.finish(0);
    expect(readdirSync(receipts)).toEqual([expect.stringMatching(new RegExp(`-cron-${first.runId}\\.json$`))]);
    expect(readdirSync(join(dir, "new"))).toHaveLength(1);
    expect(receiptPath(join(dir, "file.json"), AT, "cron", "abc")).toBe(join(dir, "file.json"));
  });

  it("prints text lines as the run goes, without repeating retries, and a summary at the end", () => {
    const stderr = fakeStderr();
    const run = startRunObservation({ command: "cron", argv: [], progress: "text", stderr });
    emitRunEvent({ type: "page_start", page: "A" });
    emitRunEvent({ type: "request", host: "w", queuedMs: 0 });
    emitRunEvent({ type: "retry", host: "w", attempt: 2, maxAttempts: 3, reason: "status 429", waitMs: 5000 });
    emitRunEvent({ type: "revisions", page: "A", fetched: 2, total: 2, more: false });
    run.finish(0);
    expect(stderr.lines.slice(0, 3)).toEqual([
      "refract: started cron\n",
      "refract: A: started\n",
      "refract: A: +2 revisions (2 so far, done)\n",
    ]);
    expect(stderr.lines).toHaveLength(4);
    expect(stderr.lines[3]).toMatch(
      /^refract: finished cron in \d+\.\ds \(exit 0\)\. 1 page, 2 revisions, 1 request, 1 retry\.\n$/,
    );
  });

  it("prints NDJSON on stderr and appends it to a progress file, each line tagged with the run", () => {
    const stderr = fakeStderr();
    const file = join(dir, "events", "run.ndjson");
    const run = startRunObservation({ command: "analyze", argv: [], progress: "ndjson", progressFile: file, stderr });
    emitRunEvent({ type: "request", host: "w", queuedMs: 0 });
    run.finish(0);
    const fromStderr = stderr.lines.map((l) => JSON.parse(l));
    const fromFile = readFileSync(file, "utf-8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(fromStderr.map((e) => e.type)).toEqual(["run_start", "request", "run_end"]);
    expect(fromFile).toEqual(fromStderr);
    expect(fromFile.every((e) => e.runId === run.runId)).toBe(true);
    expect(fromFile[2]).toMatchObject({ status: "ok", exitCode: 0, command: "analyze" });
  });
});

describe("forEachPage run events", () => {
  it("reports each page's start and how it ended", async () => {
    const seen: string[] = [];
    const run = startRunObservation({
      command: "analyze",
      argv: [],
      progress: "text",
      stderr: { write: (t: string) => seen.push(t.trim()) },
    });
    await forEachPage(
      ["A", "B"],
      1,
      async (title) => {
        if (title === "B") throw new Error("no such page");
        return title;
      },
      () => {},
    );
    run.finish(0);
    expect(seen.slice(1, 5)).toEqual([
      "refract: A: started",
      "refract: A: done",
      "refract: B: started",
      "refract: B: failed: no such page",
    ]);
  });
});

describe("withProgressNotifications", () => {
  it("sends a progress notification for each step under the client's token", async () => {
    const written: string[] = [];
    const result = await withProgressNotifications(
      "tok-1",
      async () => {
        emitRunEvent({ type: "request", host: "w", queuedMs: 0 });
        emitRunEvent({ type: "revisions", page: "A", fetched: 50, total: 50, more: true });
        emitRunEvent({ type: "revisions", page: "A", fetched: 5, total: 55, more: false });
        return "done";
      },
      (line) => written.push(line),
    );
    expect(result).toBe("done");
    expect(written.map((l) => JSON.parse(l))).toEqual([
      {
        jsonrpc: "2.0",
        method: "notifications/progress",
        params: { progressToken: "tok-1", progress: 1, message: "A: +50 revisions (50 so far, more to fetch)" },
      },
      {
        jsonrpc: "2.0",
        method: "notifications/progress",
        params: { progressToken: "tok-1", progress: 2, message: "A: +5 revisions (55 so far, done)" },
      },
    ]);
    // Nothing after the call has returned.
    emitRunEvent({ type: "page_start", page: "late" });
    expect(written).toHaveLength(2);
  });

  it("sends nothing when the client gave no token", async () => {
    const written: string[] = [];
    await withProgressNotifications(
      undefined,
      async () => emitRunEvent({ type: "page_start", page: "A" }),
      (line) => written.push(line),
    );
    expect(written).toEqual([]);
  });
});
