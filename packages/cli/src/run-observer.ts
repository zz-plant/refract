import { randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, renameSync, statSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { emitRunEvent, onRunEvent, type RunEvent, setRunTraceId } from "@refract-org/ingestion";
import { plural } from "./plural.js";
import { REFRACT_VERSION } from "./version.js";

/**
 * A request that waited this long for its slot under the rate limit gets a line of its own in
 * `--progress text`. Shorter waits are the limiter's ordinary spacing, so a line for each would
 * be one per request.
 */
export const LONG_QUEUE_MS = 1000;

/** Most errors a receipt keeps. A run over many failing pages records the first ones. */
const MAX_RECEIPT_ERRORS = 20;

/** Least time between two rewrites of a running receipt on events other than a page's end. */
const RECEIPT_REFRESH_MS = 10_000;

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}

/**
 * The line `--progress text` prints for `event`, and the message an MCP progress notification
 * carries. Undefined for an event that only counts toward the totals: a request that went out on
 * time.
 */
export function formatRunEvent(event: RunEvent): string | undefined {
  switch (event.type) {
    case "run_start":
      return `started ${event.command}`;
    case "run_end":
      return `${event.status === "ok" ? "finished" : event.status} ${event.command} (exit ${event.exitCode})${
        event.reason ? `: ${event.reason}` : ""
      }`;
    case "request":
      return event.queuedMs >= LONG_QUEUE_MS
        ? `waited ${seconds(event.queuedMs)} to stay within the rate limit (${event.host})`
        : undefined;
    case "retry":
      return `retrying a request to ${event.host} (attempt ${event.attempt}/${event.maxAttempts}, ${event.reason}, wait ${seconds(event.waitMs)})`;
    case "lag_wait":
      return `${event.host}'s databases are behind, waiting ${seconds(event.waitMs)}`;
    case "revisions":
      return `${event.page}: +${event.fetched} revisions (${event.total} so far${event.more ? ", more to fetch" : ", done"})`;
    case "cache_hit":
      return `${event.page}: ${plural(event.revisions, "revision")} from the cache`;
    case "cache_miss":
      return `${event.page}: not in the cache, reading the wiki`;
    case "page_start":
      return `${event.page}: started`;
    case "page_done": {
      const counts = [
        event.revisions !== undefined ? plural(event.revisions, "revision") : undefined,
        event.events !== undefined ? plural(event.events, "event") : undefined,
      ].filter(Boolean);
      return `${event.page}: done${counts.length ? ` (${counts.join(", ")})` : ""}`;
    }
    case "page_error":
      return `${event.page}: failed: ${event.error}`;
  }
}

/** Running totals of what a run did, kept from its events. */
export interface RunTally {
  pagesStarted: number;
  pagesDone: number;
  pagesFailed: number;
  lastPage?: string;
  revisionsFetched: number;
  requests: number;
  retries: number;
  retryWaitMs: number;
  queuedMs: number;
  longQueues: number;
  cacheHits: number;
  cacheMisses: number;
  lastEventAt?: string;
  errors: { page?: string; message: string }[];
}

export function emptyTally(): RunTally {
  return {
    pagesStarted: 0,
    pagesDone: 0,
    pagesFailed: 0,
    revisionsFetched: 0,
    requests: 0,
    retries: 0,
    retryWaitMs: 0,
    queuedMs: 0,
    longQueues: 0,
    cacheHits: 0,
    cacheMisses: 0,
    errors: [],
  };
}

/** Adds `event` to `tally`, in place. */
export function tallyRunEvent(tally: RunTally, event: RunEvent): void {
  tally.lastEventAt = event.at;
  switch (event.type) {
    case "request":
      tally.requests++;
      tally.queuedMs += event.queuedMs;
      if (event.queuedMs >= LONG_QUEUE_MS) tally.longQueues++;
      break;
    case "retry":
    case "lag_wait":
      tally.retries++;
      tally.retryWaitMs += event.waitMs;
      break;
    case "revisions":
      tally.revisionsFetched += event.fetched;
      tally.lastPage = event.page;
      break;
    case "cache_hit":
      tally.cacheHits++;
      tally.lastPage = event.page;
      break;
    case "cache_miss":
      tally.cacheMisses++;
      break;
    case "page_start":
      tally.pagesStarted++;
      tally.lastPage = event.page;
      break;
    case "page_done":
      tally.pagesDone++;
      break;
    case "page_error":
      tally.pagesFailed++;
      if (tally.errors.length < MAX_RECEIPT_ERRORS) tally.errors.push({ page: event.page, message: event.error });
      break;
  }
}

export type RunStatus = "running" | "ok" | "failed" | "interrupted";
/** Why the run stopped: it is still going, finished with exit 0, exited nonzero, threw, or got a signal. */
export type StopReason = "running" | "completed" | "nonzero_exit" | "error" | "signal";

/**
 * The record `--receipt` writes: once when the run starts, again as pages finish, and last when it
 * stops. A receipt still marked `running` long after `updatedAt` is a run that died without
 * saying so (killed, or the machine went down); no receipt at all is a run that never started.
 */
export interface RunReceipt {
  format: "refract-run-receipt/v1";
  runId: string;
  /** Correlation ID sent as `X-Refract-Trace-Id` on every wiki request in this run. */
  traceId: string;
  refractVersion: string;
  command: string;
  /** The arguments the run was given, with credential values replaced by `***`. */
  argv: string[];
  pid: number;
  startedAt: string;
  updatedAt: string;
  endedAt: string | null;
  durationMs: number;
  status: RunStatus;
  exitCode: number | null;
  stopReason: StopReason;
  /** The error or signal that stopped the run, when one did. */
  message?: string;
  /** What a nonzero exit that is a result, not a failure, meant: cron's exit 1 for new events. */
  outcome?: string;
  pages: { started: number; done: number; failed: number; last?: string };
  revisionsFetched: number;
  api: {
    requests: number;
    retries: number;
    retryWaitMs: number;
    /** Time requests spent waiting for a slot under the rate limit, summed. */
    queuedMs: number;
    /** Requests that waited at least a second for their slot. */
    longQueues: number;
    cacheHits: number;
    cacheMisses: number;
  };
  lastEventAt?: string;
  errors: { page?: string; message: string }[];
}

const SECRET_FLAGS = new Set(["--api-key", "--api-password"]);

/** `argv` with the value of every credential flag replaced by `***`, in either `--flag v` or `--flag=v` form. */
export function redactArgv(argv: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const eq = arg.indexOf("=");
    if (eq > 0 && SECRET_FLAGS.has(arg.slice(0, eq))) {
      out.push(`${arg.slice(0, eq)}=***`);
    } else if (SECRET_FLAGS.has(arg) && i + 1 < argv.length) {
      out.push(arg, "***");
      i++;
    } else {
      out.push(arg);
    }
  }
  return out;
}

/**
 * Where a receipt goes. A directory, given as one that exists or as a path ending in a
 * separator, gets a file of its own for each run, named by its start time, command and run ID,
 * so a scheduled job's receipts pile up side by side. Anything else is the file to write.
 */
export function receiptPath(given: string, startedAt: string, command: string, runId: string): string {
  const isDir = given.endsWith("/") || given.endsWith(sep) || (existsSync(given) && statSync(given).isDirectory());
  if (!isDir) return given;
  const stamp = startedAt.replace(/[:.]/g, "-");
  return join(given, `${stamp}-${command.replace(/[^a-zA-Z0-9_-]/g, "_")}-${runId}.json`);
}

function writeAtomic(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, path);
}

/** The last line `--progress text` prints: how the run ended and what it did. */
export function summarizeRun(receipt: RunReceipt): string {
  const verb = receipt.status === "ok" ? "finished" : receipt.status === "interrupted" ? "interrupted" : "failed";
  const parts = [
    receipt.pages.started ? plural(receipt.pages.started, "page") : undefined,
    receipt.pages.failed ? `${receipt.pages.failed} failed` : undefined,
    plural(receipt.revisionsFetched, "revision"),
    plural(receipt.api.requests, "request"),
    receipt.api.retries ? plural(receipt.api.retries, "retry").replace("retrys", "retries") : undefined,
    receipt.api.cacheHits ? plural(receipt.api.cacheHits, "cache hit") : undefined,
  ].filter(Boolean);
  const why = receipt.message ? `: ${receipt.message}` : receipt.outcome ? `: ${receipt.outcome}` : "";
  return `${verb} ${receipt.command} in ${seconds(receipt.durationMs)} (exit ${receipt.exitCode})${why}. ${parts.join(", ")}.`;
}

export type ProgressFormat = "text" | "ndjson";

/** The `--progress` format: true (the flag alone) is text. Throws on anything but text or ndjson. */
export function progressFormatFrom(given: string | boolean | undefined): ProgressFormat | undefined {
  if (given === undefined || given === false || given === "") return undefined;
  if (given === true) return "text";
  const format = given.trim().toLowerCase();
  if (format === "text" || format === "ndjson") return format;
  throw new Error(`--progress takes text or ndjson, not "${given}".`);
}

export interface RunObservationOptions {
  command: string;
  argv: readonly string[];
  /** Lines on `stderr` as the run goes: human text, or one JSON event per line. */
  progress?: ProgressFormat;
  /** Append every event to this file as NDJSON. */
  progressFile?: string;
  /** Write a run receipt here (a file, or a directory for one file per run). */
  receipt?: string;
  stderr?: { write(text: string): unknown };
  now?: () => number;
}

export interface RunObservation {
  readonly runId: string;
  /** The receipt's path, if one is being written. */
  readonly receiptFile?: string;
  /** Records the error that is about to end the run, for the receipt's message. */
  fail(error: unknown): void;
  /**
   * Says that exiting with `exitCode` reports a result, not a failure, as `refract cron` exits 1
   * when it found new events. A run that then exits with that code is `ok`, with `note` as its
   * outcome, unless an error was recorded.
   */
  expectExit(exitCode: number, note: string): void;
  /** Ends the run on `signal`: the receipt says interrupted. */
  interrupt(signal: string): void;
  /** Ends the run with `exitCode`. Only the first call (or an interrupt) counts. */
  finish(exitCode: number): void;
  /** The receipt as it stands. */
  receipt(): RunReceipt;
}

/**
 * Starts watching this process's run events. With `progress`, writes each to `stderr` as it
 * happens; with `progressFile`, appends each to that file; with `receipt`, keeps a receipt on disk
 * from the first moment, so a run that stops for any reason leaves a record of how far it got.
 * Every write is synchronous, so `finish` can run from a process `exit` handler.
 */
export function startRunObservation(options: RunObservationOptions): RunObservation {
  const now = options.now ?? Date.now;
  const stderr = options.stderr ?? process.stderr;
  const runId = randomUUID().slice(0, 8);
  const traceId = randomUUID().replaceAll("-", "");
  setRunTraceId(traceId);
  const startedMs = now();
  const startedAt = new Date(startedMs).toISOString();
  const tally = emptyTally();
  const argv = redactArgv(options.argv);
  const receiptFile = options.receipt ? receiptPath(options.receipt, startedAt, options.command, runId) : undefined;
  let fd: number | undefined;
  if (options.progressFile) {
    mkdirSync(dirname(options.progressFile), { recursive: true });
    fd = openSync(options.progressFile, "a");
  }

  let status: RunStatus = "running";
  let stopReason: StopReason = "running";
  let message: string | undefined;
  let expected: { exitCode: number; note: string } | undefined;
  let outcome: string | undefined;
  let exitCode: number | null = null;
  let endedMs: number | undefined;
  let lastWrite = 0;
  let finished = false;

  const receipt = (): RunReceipt => {
    const at = endedMs ?? now();
    return {
      format: "refract-run-receipt/v1",
      runId,
      traceId,
      refractVersion: REFRACT_VERSION,
      command: options.command,
      argv,
      pid: process.pid,
      startedAt,
      updatedAt: new Date(at).toISOString(),
      endedAt: endedMs === undefined ? null : new Date(endedMs).toISOString(),
      durationMs: at - startedMs,
      status,
      exitCode,
      stopReason,
      ...(message ? { message } : {}),
      ...(outcome ? { outcome } : {}),
      pages: {
        started: tally.pagesStarted,
        done: tally.pagesDone,
        failed: tally.pagesFailed,
        ...(tally.lastPage ? { last: tally.lastPage } : {}),
      },
      revisionsFetched: tally.revisionsFetched,
      api: {
        requests: tally.requests,
        retries: tally.retries,
        retryWaitMs: tally.retryWaitMs,
        queuedMs: tally.queuedMs,
        longQueues: tally.longQueues,
        cacheHits: tally.cacheHits,
        cacheMisses: tally.cacheMisses,
      },
      ...(tally.lastEventAt ? { lastEventAt: tally.lastEventAt } : {}),
      errors: tally.errors,
    };
  };

  const writeReceipt = () => {
    if (!receiptFile) return;
    lastWrite = now();
    try {
      writeAtomic(receiptFile, receipt());
    } catch (err) {
      stderr.write(`refract: could not write the run receipt ${receiptFile}: ${(err as Error).message}\n`);
    }
  };

  const unsubscribe = onRunEvent((event) => {
    tallyRunEvent(tally, event);
    if (options.progress === "ndjson") stderr.write(`${JSON.stringify({ runId, ...event })}\n`);
    // Retries and lag waits already print their own line on stderr, so text mode does not print them
    // twice, and the end of the run gets the summary line `finish` writes.
    else if (
      options.progress === "text" &&
      event.type !== "retry" &&
      event.type !== "lag_wait" &&
      event.type !== "run_end"
    ) {
      const line = formatRunEvent(event);
      if (line) stderr.write(`refract: ${line}\n`);
    }
    if (fd !== undefined) writeSync(fd, `${JSON.stringify({ runId, ...event })}\n`);
    const pageEnded = event.type === "page_done" || event.type === "page_error";
    if (receiptFile && event.type !== "run_end" && (pageEnded || now() - lastWrite >= RECEIPT_REFRESH_MS)) {
      writeReceipt();
    }
  });

  writeReceipt();
  emitRunEvent({ type: "run_start", command: options.command });

  const end = (code: number) => {
    if (finished) return;
    finished = true;
    exitCode = code;
    if (status === "running") {
      const result = !message && code !== 0 && expected?.exitCode === code;
      if (result) outcome = expected?.note;
      status = code === 0 || result ? "ok" : "failed";
      stopReason = message ? "error" : code === 0 || result ? "completed" : "nonzero_exit";
    }
    emitRunEvent({
      type: "run_end",
      command: options.command,
      status,
      exitCode: code,
      ...(message ? { reason: message } : {}),
    });
    endedMs = now();
    unsubscribe();
    setRunTraceId(null);
    if (options.progress === "text") stderr.write(`refract: ${summarizeRun(receipt())}\n`);
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // Already closed.
      }
      fd = undefined;
    }
    writeReceipt();
  };

  return {
    runId,
    receiptFile,
    fail(error: unknown) {
      if (finished) return;
      message = error instanceof Error ? error.message : String(error);
      if (tally.errors.length < MAX_RECEIPT_ERRORS) tally.errors.push({ message });
    },
    expectExit(code: number, note: string) {
      expected = { exitCode: code, note };
    },
    interrupt(signal: string) {
      if (finished) return;
      status = "interrupted";
      stopReason = "signal";
      message = `stopped by ${signal}`;
    },
    finish: end,
    receipt,
  };
}
