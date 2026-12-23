import { ConcurrencyLimit, MinuteBudget } from "./rate-limiter.js";

/**
 * The User-Agent sent when none is given and none has been set with setDefaultUserAgent. Wikimedia
 * asks automated clients to name themselves and a contact; pass your own for your deployment.
 */
export const DEFAULT_USER_AGENT = "Refract/0.1.0 (https://github.com/refract-org/refract; refract@nextconsensus.com)";

let currentUserAgent = DEFAULT_USER_AGENT;

/**
 * Sets the User-Agent that MediaWikiClient and WikimediaStreamClient send when their own
 * `userAgent` option is not given, for clients made after the call. Wikimedia's User-Agent policy
 * asks for the operator's name and a contact (a URL or an email), then the library:
 * `MyTool/1.0 (https://example.org/mytool; me@example.org) Refract/0.11.0`. `undefined` restores
 * DEFAULT_USER_AGENT.
 */
export function setDefaultUserAgent(userAgent: string | undefined): void {
  currentUserAgent = userAgent?.trim() || DEFAULT_USER_AGENT;
}

/** The User-Agent a client sends when it is given none. */
export function defaultUserAgent(): string {
  return currentUserAgent;
}

/**
 * Requests a minute a client sends to Wikimedia's wikis unless told otherwise. Wikimedia allows a
 * client named only by its User-Agent 200 a minute, counted across all its sites and APIs
 * (https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits); 180 leaves room for requests that
 * arrive bunched.
 */
export const WIKIMEDIA_REQUESTS_PER_MINUTE = 180;

const WIKIMEDIA_DOMAINS = [
  "wikipedia.org",
  "wikimedia.org",
  "wikidata.org",
  "wiktionary.org",
  "wikibooks.org",
  "wikinews.org",
  "wikiquote.org",
  "wikisource.org",
  "wikiversity.org",
  "wikivoyage.org",
  "wikifunctions.org",
  "mediawiki.org",
];

/** Whether a URL is on one of the Wikimedia Foundation's wikis, which share one rate limit. */
export function isWikimediaUrl(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return WIKIMEDIA_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

/**
 * One budget for every client of a Wikimedia wiki in this process: Wikimedia counts a client's
 * requests across its sites, so two clients on two language editions spend the same allowance.
 */
export const wikimediaBudget = new MinuteBudget(WIKIMEDIA_REQUESTS_PER_MINUTE);

/** Requests to Wikimedia's wikis in flight at once. Wikimedia asks automated clients for 3 or fewer. */
export const WIKIMEDIA_MAX_CONCURRENT = 3;

/**
 * Every client of a Wikimedia wiki in this process takes turns from this, so parallel pages and
 * parallel revision batches together keep to WIKIMEDIA_MAX_CONCURRENT requests in flight.
 */
export const wikimediaConcurrency = new ConcurrencyLimit(WIKIMEDIA_MAX_CONCURRENT);

/**
 * Sets the requests a minute that clients of Wikimedia's wikis share, for an operator Wikimedia
 * allows more than a client named only by its User-Agent: 2,000 for a signed-in established editor.
 * `undefined` restores WIKIMEDIA_REQUESTS_PER_MINUTE. A client given its own `requestsPerMinute` is
 * unaffected.
 */
export function setWikimediaRequestsPerMinute(perMinute: number | undefined): void {
  wikimediaBudget.perMinute = perMinute ?? WIKIMEDIA_REQUESTS_PER_MINUTE;
}

let currentMaxlag: number | undefined;

/**
 * How long a client using the default maxlag keeps waiting for a wiki's lagged replicas, from the
 * first refusal, before it sends the request without maxlag.
 */
export const MAXLAG_PATIENCE_MS = 5 * 60_000;

/**
 * Sets the `maxlag`, in seconds, that MediaWikiClient sends when its own `maxlag` option is not
 * given, for clients made after the call. Wikimedia asks unattended tools to send one (5 is
 * customary) so that they pause while its database replicas are behind. Unlike a client's own
 * option, which gives up after three refusals, this one waits for up to MAXLAG_PATIENCE_MS and then
 * sends the request without it, so it can slow a run but not fail one. `undefined`, the starting
 * value, sends nothing.
 */
export function setDefaultMaxlag(seconds: number | undefined): void {
  if (seconds !== undefined && (!Number.isFinite(seconds) || seconds < 1)) {
    throw new RangeError(`maxlag takes a number of seconds of 1 or more, got ${seconds}`);
  }
  currentMaxlag = seconds;
}

/** The maxlag a client sends when it is given none, if any. */
export function defaultMaxlag(): number | undefined {
  return currentMaxlag;
}

/**
 * When each wiki, by host, began refusing requests for lag, shared by the process's clients so that
 * the pages of one run share one stretch of patience. Cleared by the first request it accepts.
 */
export const lagSince = new Map<string, number>();
