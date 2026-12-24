/** When and how long `MediaWikiClient` waits before it sends a request again. */

/** Longest a single Retry-After is honoured. Past this, giving up is better than hanging a run. */
const MAX_RETRY_WAIT_MS = 60_000;

/** The wait after a 429 that names none. Wikimedia asks for at least five seconds. */
export const RATE_LIMITED_WAIT_MS = 5000;

/** The longest one wait for lagged replicas grows to, unless the server's Retry-After asks for more. */
export const MAX_LAG_WAIT_MS = 30_000;

/**
 * Error codes MediaWiki returns in an HTTP 200 body that mean "not now" rather
 * than "not ever": replication lag over the caller's maxlag, a rate limit, or a
 * wiki in read-only maintenance.
 */
export const RETRYABLE_API_ERRORS = new Set(["maxlag", "ratelimited", "readonly"]);

/**
 * An error MediaWiki reported in the response body. The action API answers most
 * failures with HTTP 200 and an `error` object, so a client that only checks the
 * status reads a lag or rate-limit refusal as an empty page and returns whatever
 * it had collected so far as though it were the whole history.
 */
export class MediaWikiApiError extends Error {
  readonly code: string;
  readonly info: string;

  constructor(code: string, info: string, url: string) {
    super(`MediaWiki API error ${code}: ${info} for ${url}`);
    this.name = "MediaWikiApiError";
    this.code = code;
    this.info = info;
  }
}

/**
 * Milliseconds a Retry-After header asks for. It may be delta-seconds or an
 * HTTP-date; the date form used to parse to NaN, which setTimeout treats as 0,
 * so the retry went out immediately and was refused again.
 */
export function retryAfterMs(header: string | null | undefined, now: number = Date.now()): number | undefined {
  if (!header) return undefined;
  const value = header.trim();
  if (/^\d+$/.test(value)) return Math.min(Number(value) * 1000, MAX_RETRY_WAIT_MS);
  const at = Date.parse(value);
  if (Number.isNaN(at)) return undefined;
  return Math.min(Math.max(0, at - now), MAX_RETRY_WAIT_MS);
}

export function backoffMs(attempt: number): number {
  return 2 ** attempt * 1000;
}

export function describeFailure(err: unknown): string {
  if (err instanceof Error) return err.name === "TimeoutError" ? "timed out" : err.message;
  return String(err);
}
