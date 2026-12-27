/**
 * What a run is doing, as it happens: each request sent to a wiki, each batch of revisions that
 * arrives, each retry and its wait, each page started and finished. Nothing is emitted to anyone
 * until a listener subscribes, so a library caller that never calls `onRunEvent` pays one array
 * check per request and sees no change in output.
 *
 * The CLI turns these into `--progress` lines, an NDJSON `--progress-file` and a `--receipt`;
 * the MCP server turns them into `notifications/progress` for a tool call that asked for them.
 */
export type RunEventBody =
  /** A command began. `pages` is how many it was given, when it was given a list. */
  | { type: "run_start"; command: string; pages?: number }
  /** A command ended. `status` is `ok` for exit code 0. */
  | {
      type: "run_end";
      command: string;
      status: "ok" | "failed" | "interrupted";
      exitCode: number;
      reason?: string;
    }
  /** A request went to a wiki. `queuedMs` is how long it waited for a slot under the rate limit. */
  | { type: "request"; host: string; queuedMs: number }
  /**
   * A request is being sent again. `reason` is what came back: `status 429`, `API error maxlag`,
   * or the network failure. `waitMs` is the wait before the next attempt.
   */
  | { type: "retry"; host: string; attempt: number; maxAttempts: number; reason: string; waitMs: number }
  /**
   * The wiki refused a request because its database replicas are behind (`maxlag`), and it goes
   * again after `waitMs`. Only for a maxlag from setDefaultMaxlag; a client's own gives `retry`.
   */
  | { type: "lag_wait"; host: string; waitMs: number }
  /** A batch of revisions arrived for `page`: `fetched` in this batch, `total` so far. */
  | { type: "revisions"; page: string; fetched: number; total: number; more: boolean }
  /** Revisions for `page` were read from the local cache instead of the wiki. */
  | { type: "cache_hit"; page: string; revisions: number }
  /** The cache was asked for `page` and could not serve the range, so the wiki was read. */
  | { type: "cache_miss"; page: string }
  | { type: "page_start"; page: string }
  | { type: "page_done"; page: string; revisions?: number; events?: number }
  | { type: "page_error"; page: string; error: string };

/** A run event with the time it was emitted, as an ISO string. */
export type RunEvent = RunEventBody & { at: string };

export type RunEventListener = (event: RunEvent) => void;

const listeners: RunEventListener[] = [];
let activeTraceId: string | null = null;

/** Sets the trace ID sent as `X-Refract-Trace-Id` on requests in this process, or clears it. */
export function setRunTraceId(traceId: string | null): void {
  activeTraceId = traceId;
}

/** The trace ID currently attached to requests, if any. */
export function getRunTraceId(): string | null {
  return activeTraceId;
}

/**
 * Calls `listener` with every run event emitted from now on, in this process, until the returned
 * function is called. A listener that throws is skipped for that event; it never stops the run.
 */
export function onRunEvent(listener: RunEventListener): () => void {
  listeners.push(listener);
  return () => {
    const index = listeners.indexOf(listener);
    if (index >= 0) listeners.splice(index, 1);
  };
}

/** Whether anything is listening, so a caller can skip building an event nobody reads. */
export function hasRunEventListeners(): boolean {
  return listeners.length > 0;
}

/** Stamps `event` with the time and passes it to every listener. */
export function emitRunEvent(event: RunEventBody): void {
  if (listeners.length === 0) return;
  const stamped = { ...event, at: new Date().toISOString() } as RunEvent;
  for (const listener of [...listeners]) {
    try {
      listener(stamped);
    } catch {
      // Observing a run must never end it.
    }
  }
}

/** The host a request went to, for events: never the query string, which can carry a title. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}
