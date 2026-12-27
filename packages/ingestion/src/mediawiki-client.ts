import type { DiffResult, Revision } from "@refract-org/evidence-graph";
import { accountAgeAt, classifyListedUser, isIpAddress, USERS_PER_REQUEST } from "./account-class.js";
import {
  type ClientCredentialsGrant,
  defaultClientCredentials,
  grantFor,
  tokenBelongsOn,
  tokenUrlFor,
} from "./client-credentials.js";
import { computeFullHistoryTelemetry } from "./history-telemetry.js";
import type {
  AuthConfig,
  DiffFetcher,
  KnowledgeSource,
  MoveFetcher,
  PageMove,
  ProtectionLogEvent,
  RevisionFetcher,
  RevisionOptions,
  RevisionSource,
  SourceEntity,
  SourceQuery,
} from "./index.js";
import {
  type LongitudinalHistoryOptions,
  type LongitudinalHistoryResult,
  selectLongitudinalRevisionsWithExclusions,
} from "./longitudinal-selection.js";
import {
  type CompareResponse,
  type ExternalLinkUsage,
  type ExternalLinkUsageResponse,
  flaggedActorClass,
  formatTimestamp,
  hiddenFields,
  type LanguageLink,
  type LanguageLinkResponse,
  type LogEventResponse,
  parseUnifiedDiff,
  type RawRevision,
  type ResolvedTitle,
  type RevisionAtResult,
  type RevisionQueryResponse,
  type SiteInfo,
  type SiteInfoResponse,
  type TitleQueryResponse,
  type UsersQueryResponse,
} from "./mediawiki-responses.js";
import {
  backoffMs,
  describeFailure,
  MAX_LAG_WAIT_MS,
  MediaWikiApiError,
  RATE_LIMITED_WAIT_MS,
  RETRYABLE_API_ERRORS,
  retryAfterMs,
} from "./mediawiki-retry.js";
import { protectionExpiry, protectionLevel, protectionReasonCategory } from "./protection-log.js";
import { ConcurrencyLimit, MinuteBudget, RateLimiter } from "./rate-limiter.js";
import type { RevisionMetadata } from "./revision-metadata.js";
import { emitRunEvent, getRunTraceId, hasRunEventListeners, hostOf } from "./run-events.js";
import { type RawVisibilityLogEntry, type VisibilityLogEvent, visibilityLogEvent } from "./visibility-log.js";
import {
  defaultMaxlag,
  defaultUserAgent,
  isWikimediaUrl,
  lagSince,
  MAXLAG_PATIENCE_MS,
  wikimediaBudget,
  wikimediaConcurrency,
} from "./wikimedia.js";

// Moved to files of their own, and still exported here for code that imports this file by path.
export {
  computeFullHistoryTelemetry,
  type FullHistoryTelemetry,
  type MonthlyVelocityBucket,
  type YearlyPressure,
  type YearlyPressureInput,
  yearlyPressure,
} from "./history-telemetry.js";
export {
  type LongitudinalCoverage,
  type LongitudinalHistoryOptions,
  type LongitudinalHistoryResult,
  type SelectLongitudinalOptions,
  selectLongitudinalRevisions,
} from "./longitudinal-selection.js";
export type {
  ExternalLinkUsage,
  LanguageLink,
  ResolvedTitle,
  RevisionAtResult,
  SiteInfo,
} from "./mediawiki-responses.js";
export { MediaWikiApiError, retryAfterMs } from "./mediawiki-retry.js";
export { findRevertedStates, type RevertedStateOptions } from "./reverted-states.js";
export type { RevisionMetadata } from "./revision-metadata.js";

const DEFAULT_API_URL = "https://en.wikipedia.org/w/api.php";
const MAX_REVISIONS_PER_REQUEST = 500;
/** The most revision IDs `revids=` takes in one request. */
const MAX_REVIDS_PER_REQUEST = 50;
const MAX_ATTEMPTS = 3;

interface PageInfo {
  pageId: number;
  title: string;
}

/**
 * Reads a MediaWiki wiki's Action API: revisions with or without text, logs, talk pages, language
 * links, diffs and account kinds. Requests share one rate limiter, keep to Wikimedia's requests a
 * minute on its wikis, retry on Retry-After and MediaWiki's not-now errors, and send `maxlag` when
 * it is set.
 */
export class MediaWikiClient implements RevisionFetcher, RevisionSource, DiffFetcher, MoveFetcher, KnowledgeSource {
  readonly sourceId = "mediawiki";
  readonly sourceName = "MediaWiki";
  private rateLimiter: RateLimiter;
  private concurrency?: ConcurrencyLimit;
  private userAgent: string;
  private apiUrl: string;
  private auth?: AuthConfig;
  private grant?: ClientCredentialsGrant;
  private maxlag?: number;
  /** The maxlag came from setDefaultMaxlag, so its refusals are waited out and never end the run. */
  private lagIsPatient: boolean;

  /**
   * @param options.maxlag  Sent as `maxlag` on every request. Wikimedia asks
   *   automated clients to set it (5 is customary) so they back off when
   *   database replicas lag; a refusal is retried after the server's
   *   Retry-After, and the third in a row throws. Unset, the one set with
   *   setDefaultMaxlag, if any, whose refusals are waited out instead: see
   *   there.
   * @param options.userAgent  Sent as is. Without it, the one set with
   *   setDefaultUserAgent, or DEFAULT_USER_AGENT.
   * @param options.minDelayMs  Least time between two requests (default 25).
   * @param options.requestsPerMinute  Most requests in any 60 seconds. Unset,
   *   a client of a Wikimedia wiki shares WIKIMEDIA_REQUESTS_PER_MINUTE (180)
   *   with every other such client in the process, because Wikimedia counts a
   *   client's requests across its sites, and a client of any other wiki has
   *   no such limit. A number gives this client a budget of its own, for a
   *   wiki with a different allowance or a signed-in account Wikimedia
   *   allows more; Infinity removes the limit.
   * @param options.maxConcurrent  Most requests in flight at once. Unset, a
   *   client of a Wikimedia wiki shares WIKIMEDIA_MAX_CONCURRENT (3) with
   *   every other such client in the process, so `concurrency` options and
   *   pages read in parallel add up to no more than Wikimedia asks for; a
   *   client of any other wiki has no such limit. A number gives this client
   *   a limit of its own; Infinity removes it.
   * @param options.auth  Credentials for the wiki. `clientCredentials` signs
   *   in with OAuth 2's client-credentials flow: the client fetches a
   *   short-lived token and renews it, and Wikimedia counts its requests as
   *   that account's. They are used only on the wiki that issues the token
   *   (any Wikimedia wiki for Wikimedia's), and take the place of `apiKey`
   *   there; on any other wiki they are left out and nothing is sent.
   *   Without them, the ones set with setDefaultClientCredentials.
   */
  constructor(options?: {
    apiUrl?: string;
    userAgent?: string;
    minDelayMs?: number;
    requestsPerMinute?: number;
    maxConcurrent?: number;
    auth?: AuthConfig;
    maxlag?: number;
  }) {
    this.apiUrl = options?.apiUrl ?? DEFAULT_API_URL;
    this.userAgent = options?.userAgent ?? defaultUserAgent();
    const budget =
      options?.requestsPerMinute !== undefined
        ? new MinuteBudget(options.requestsPerMinute)
        : isWikimediaUrl(this.apiUrl)
          ? wikimediaBudget
          : undefined;
    this.rateLimiter = new RateLimiter(options?.minDelayMs ?? 25, budget);
    this.concurrency =
      options?.maxConcurrent !== undefined
        ? new ConcurrencyLimit(options.maxConcurrent)
        : isWikimediaUrl(this.apiUrl)
          ? wikimediaConcurrency
          : undefined;
    this.auth = options?.auth;
    const credentials = options?.auth?.clientCredentials ?? defaultClientCredentials();
    const tokenUrl = credentials && tokenUrlFor(this.apiUrl, credentials.tokenUrl);
    if (credentials && tokenUrl && tokenBelongsOn(this.apiUrl, tokenUrl)) this.grant = grantFor(credentials, tokenUrl);
    this.maxlag = options?.maxlag ?? defaultMaxlag();
    this.lagIsPatient = options?.maxlag === undefined;
  }

  async fetchTalkRevisions(pageTitle: string, options?: RevisionOptions, talkPrefix?: string): Promise<Revision[]> {
    const prefix = talkPrefix ?? "Talk:";
    const talkTitle = `${prefix}${pageTitle}`;
    return this.fetchRevisions(talkTitle, options);
  }

  async fetchRevisions(pageTitle: string, options?: RevisionOptions): Promise<Revision[]> {
    const revisions: Revision[] = [];
    for await (const revision of this.streamRevisions(pageTitle, options)) revisions.push(revision);
    return revisions;
  }

  /**
   * Yield a page's revisions in API order, one at a time, as `fetchRevisions` reads them. Each
   * request carries up to the content limit, so callers processing revisions incrementally do
   * not hold a whole history's wikitext in memory. Bound the run with `endRevId` when the
   * caller already read metadata, so revisions added after that snapshot are not mixed in.
   */
  async *streamRevisions(pageTitle: string, options?: RevisionOptions): AsyncGenerator<Revision> {
    const limit = Math.min(options?.limit ?? MAX_REVISIONS_PER_REQUEST, MAX_REVISIONS_PER_REQUEST);
    let rvcontinue: string | undefined;
    let pageInfo: PageInfo | null = null;
    // Revisions already reported in a `revisions` event, so each event counts only its batch.
    let reported = 0;
    let collected = 0;
    let yielded = 0;

    while (true) {
      const params = new URLSearchParams({
        action: "query",
        prop: "revisions",
        titles: pageTitle,
        rvprop: "content|ids|timestamp|flags|comment|size|user",
        rvslots: "main",
        rvlimit: String(limit),
        format: "json",
        formatversion: "2",
      });

      const isNewer = options?.direction === "newer";
      params.set("rvdir", isNewer ? "newer" : "older");

      if (options?.start && options?.end) {
        params.set("rvstart", formatTimestamp(isNewer ? options.start : options.end));
        params.set("rvend", formatTimestamp(isNewer ? options.end : options.start));
      } else if (options?.start) {
        params.set("rvstart", formatTimestamp(options.start));
      } else if (options?.end) {
        params.set("rvend", formatTimestamp(options.end));
      }
      if (options?.startRevId) {
        params.set("rvstartid", String(options.startRevId));
      }
      if (options?.endRevId) {
        params.set("rvendid", String(options.endRevId));
      }

      if (rvcontinue) {
        params.set("rvcontinue", rvcontinue);
      }

      const url = `${this.apiUrl}?${params.toString()}`;
      const data = await this.getJson<RevisionQueryResponse>(url);

      if (!data.query?.pages) {
        break;
      }

      const batch: Revision[] = [];
      for (const page of Object.values(data.query.pages)) {
        if (page.missing) continue;
        if (!pageInfo) {
          pageInfo = { pageId: page.pageid, title: page.title };
        }
        if (page.revisions) {
          for (const rev of page.revisions) {
            batch.push(this.mapRevision(rev, pageInfo));
          }
        }
      }
      collected += batch.length;

      const more = !!data.continue?.rvcontinue && !(options?.limit !== undefined && collected >= options.limit);
      if (hasRunEventListeners()) {
        const total = options?.limit !== undefined ? Math.min(collected, options.limit) : collected;
        emitRunEvent({ type: "revisions", page: pageTitle, fetched: total - reported, total, more });
        reported = total;
      }

      for (const revision of batch) {
        if (options?.limit !== undefined && yielded >= options.limit) break;
        yielded++;
        yield revision;
      }

      if (data.continue?.rvcontinue) {
        rvcontinue = data.continue.rvcontinue;
        if (options?.limit !== undefined && collected >= options.limit) break;
      } else {
        break;
      }
    }
  }

  async fetchPageMoves(pageTitle: string): Promise<PageMove[]> {
    const moves: PageMove[] = [];
    let lecontinue: string | undefined;

    while (true) {
      const params = new URLSearchParams({
        action: "query",
        list: "logevents",
        letype: "move",
        letitle: pageTitle,
        lelimit: "50",
        format: "json",
        formatversion: "2",
      });

      if (lecontinue) params.set("lecontinue", lecontinue);

      const url = `${this.apiUrl}?${params.toString()}`;
      const data = await this.getJson<LogEventResponse & { continue?: { lecontinue: string } }>(url);

      if (!data.query?.logevents) break;

      for (const entry of data.query.logevents) {
        moves.push({
          oldTitle: entry.title,
          newTitle: entry.params?.target_title ?? "",
          timestamp: entry.timestamp,
          revId: entry.logid,
          comment: entry.comment ?? "",
        });
      }

      if (data.continue?.lecontinue) {
        lecontinue = data.continue.lecontinue;
      } else {
        break;
      }
    }

    return moves;
  }

  async fetchProtectionLogs(pageTitle: string): Promise<ProtectionLogEvent[]> {
    const events: ProtectionLogEvent[] = [];
    let lecontinue: string | undefined;

    while (true) {
      const params = new URLSearchParams({
        action: "query",
        list: "logevents",
        letype: "protect",
        letitle: pageTitle,
        lelimit: "50",
        // leprop replaces the default property set rather than adding to it.
        // "details" alone returned entries with no logid, title, timestamp,
        // comment or action, so every protection event came back undated.
        leprop: "ids|title|type|timestamp|comment|details",
        format: "json",
        formatversion: "2",
      });

      if (lecontinue) params.set("lecontinue", lecontinue);

      const url = `${this.apiUrl}?${params.toString()}`;
      const data = await this.getJson<{
        query?: {
          logevents?: Array<{
            logid: number;
            title: string;
            timestamp: string;
            comment: string;
            action: string;
            params?: {
              // The API names this "details"; "detail" is read too so a
              // fixture written against the old field still parses.
              details?: Array<{ type?: string; level?: string; expiry?: string }>;
              detail?: Array<{ type?: string; level?: string; expiry?: string }>;
              // Entries logged before details existed (about 2009–2014) carry
              // the levels only here: "[edit=autoconfirmed] (indefinite)".
              description?: string;
            };
          }>;
        };
        continue?: { lecontinue: string };
      }>(url);

      if (data.query?.logevents) {
        for (const entry of data.query.logevents) {
          const comment = entry.comment ?? "";
          const read = {
            comment,
            details: entry.params?.details ?? entry.params?.detail,
            description: entry.params?.description,
          };
          const level = protectionLevel(read);
          const expiry = level ? protectionExpiry(read) : undefined;
          events.push({
            logId: entry.logid,
            pageTitle: entry.title,
            timestamp: entry.timestamp,
            comment,
            action: entry.action as ProtectionLogEvent["action"],
            ...(level ? { level } : {}),
            ...(expiry !== undefined ? { expiry } : {}),
            reasonCategory: protectionReasonCategory(comment),
          });
        }
      }

      if (data.continue?.lecontinue) {
        lecontinue = data.continue.lecontinue;
      } else {
        break;
      }
    }

    return events;
  }

  /**
   * The page's public log of revisions hidden and shown again (`delete/revision`), oldest first:
   * what each entry hid or showed, of which revisions, when, and the reason given. Not who did it.
   * A hiding by an oversighter ("suppression") is not in this log, nor is an entry whose own
   * details were hidden, so a revision can be hidden with no entry here.
   */
  async fetchVisibilityLogs(pageTitle: string): Promise<VisibilityLogEvent[]> {
    const events: VisibilityLogEvent[] = [];
    let next: Record<string, string> = {};
    for (;;) {
      const params = new URLSearchParams({
        action: "query",
        list: "logevents",
        leaction: "delete/revision",
        letitle: pageTitle,
        lelimit: "500",
        ledir: "newer",
        leprop: "ids|type|timestamp|comment|details",
        format: "json",
        formatversion: "2",
        ...next,
      });
      const data = await this.getJson<{
        query?: { logevents?: RawVisibilityLogEntry[] };
        continue?: Record<string, string | number>;
      }>(`${this.apiUrl}?${params.toString()}`);
      for (const entry of data.query?.logevents ?? []) {
        const event = visibilityLogEvent(entry);
        if (event) events.push(event);
      }
      if (!data.continue) break;
      next = Object.fromEntries(Object.entries(data.continue).map(([key, value]) => [key, String(value)]));
    }
    return events;
  }

  /**
   * Pages that currently link to a URL pattern, from `list=exturlusage` (what
   * Special:LinkSearch shows). `query` is a host with an optional path and no
   * protocol, e.g. `example.org` or `example.org/news`; a leading `*.` also
   * matches subdomains. Both http and https links match. Results are links
   * in the wiki's link table now: a link already removed from every page is
   * not found. Follows MediaWiki's `continue` protocol until done or until
   * `maxLinks` links have been read.
   */
  async fetchExternalLinkUsage(
    query: string,
    options: { namespace?: number; maxLinks?: number } = {},
  ): Promise<ExternalLinkUsage[]> {
    const links: ExternalLinkUsage[] = [];
    const max = options.maxLinks ?? Number.POSITIVE_INFINITY;
    let next: Record<string, string> = {};
    while (links.length < max) {
      const params = new URLSearchParams({
        action: "query",
        list: "exturlusage",
        euquery: query,
        euprop: "ids|title|url",
        eunamespace: String(options.namespace ?? 0),
        eulimit: "500",
        format: "json",
        formatversion: "2",
        ...next,
      });
      const data = await this.getJson<ExternalLinkUsageResponse>(`${this.apiUrl}?${params.toString()}`);
      for (const entry of data.query?.exturlusage ?? []) {
        if (links.length >= max) break;
        links.push({ pageId: entry.pageid, namespace: entry.ns, title: entry.title, url: entry.url });
      }
      if (!data.continue) break;
      // Pass every continuation value back, whatever its key: euoffset on
      // older MediaWiki, eucontinue on newer.
      next = Object.fromEntries(Object.entries(data.continue).map(([key, value]) => [key, String(value)]));
    }
    return links;
  }

  /**
   * The page's interlanguage links: for each other-language edition that has
   * the topic, its interwiki prefix and the page's title there, from
   * `prop=langlinks`. Follows a redirect from `pageTitle` first. Empty when
   * the page has none or does not exist.
   */
  async fetchLanguageLinks(pageTitle: string): Promise<LanguageLink[]> {
    const links: LanguageLink[] = [];
    let next: Record<string, string> = {};
    for (;;) {
      const params = new URLSearchParams({
        action: "query",
        prop: "langlinks",
        titles: pageTitle,
        redirects: "1",
        lllimit: "max",
        format: "json",
        formatversion: "2",
        ...next,
      });
      const data = await this.getJson<LanguageLinkResponse>(`${this.apiUrl}?${params.toString()}`);
      for (const page of data.query?.pages ?? []) {
        for (const link of page.langlinks ?? []) links.push({ lang: link.lang, title: link.title });
      }
      if (!data.continue) break;
      next = Object.fromEntries(Object.entries(data.continue).map(([key, value]) => [key, String(value)]));
    }
    return links;
  }

  /** The wiki's content language and database name, from `meta=siteinfo`. */
  async fetchSiteInfo(): Promise<SiteInfo> {
    const params = new URLSearchParams({
      action: "query",
      meta: "siteinfo",
      siprop: "general",
      format: "json",
      formatversion: "2",
    });
    const data = await this.getJson<SiteInfoResponse>(`${this.apiUrl}?${params.toString()}`);
    const general = data.query?.general;
    if (!general) throw new Error(`No site information from ${this.apiUrl}`);
    return { lang: general.lang, wikiId: general.wikiid, siteName: general.sitename };
  }

  async fetchEntities(query: SourceQuery): Promise<SourceEntity[]> {
    const params = new URLSearchParams({
      action: "query",
      list: "search",
      srsearch: query.query,
      srlimit: String(query.limit ?? 10),
      format: "json",
      formatversion: "2",
    });
    const data = await this.getJson<{
      query?: { search?: Array<{ title: string; pageid: number }> };
    }>(`${this.apiUrl}?${params.toString()}`);
    return (data.query?.search ?? []).map((r) => ({
      entityId: String(r.pageid),
      title: r.title,
      type: "page",
      metadata: { api: this.apiUrl },
    }));
  }

  async fetchDiff(fromRevId: number, toRevId: number): Promise<DiffResult> {
    const params = new URLSearchParams({
      action: "compare",
      fromrev: String(fromRevId),
      torev: String(toRevId),
      format: "json",
      formatversion: "2",
    });

    const url = `${this.apiUrl}?${params.toString()}`;
    const data = await this.getJson<CompareResponse>(url);

    if (!data.compare) {
      throw new Error(`Failed to fetch diff for revisions ${fromRevId} -> ${toRevId}`);
    }

    const sizeDelta = data.compare.tosize - data.compare.fromsize;
    const lines = data.compare["*"] ? parseUnifiedDiff(data.compare["*"]) : [];

    return {
      fromRevId: data.compare.fromrevid,
      toRevId: data.compare.torevid,
      lines,
      sections: [],
      sizeDelta,
    };
  }

  /**
   * GET a JSON response, treating an `error` object in a 200 body as the
   * failure it is: retried after the server's Retry-After when MediaWiki says
   * "not now" (maxlag, ratelimited, readonly), thrown as MediaWikiApiError
   * otherwise. Never returned as data.
   *
   * With a maxlag from setDefaultMaxlag, a lag refusal is waited out for up to MAXLAG_PATIENCE_MS
   * and the request then goes without maxlag, so asking for the pause cannot fail a run.
   */
  private async getJson<T>(url: string): Promise<T> {
    let target = this.maxlag === undefined ? url : `${url}&maxlag=${this.maxlag}`;
    const host = hostOf(url);
    let lagWaits = 0;
    for (let attempt = 1; ; attempt++) {
      const response = await this.fetch(target);
      const data = (await response.json()) as T & { error?: { code?: string; info?: string } };
      const error = data?.error;
      if (error?.code !== "maxlag" && target !== url) lagSince.delete(host);
      if (!error) return data;

      const code = error.code ?? "unknown";
      if (code === "maxlag" && this.lagIsPatient && target !== url) {
        // Lag waits are counted apart from the other retries, so a lagged wiki leaves those intact.
        attempt--;
        lagWaits++;
        const now = Date.now();
        const since = lagSince.get(host) ?? now;
        lagSince.set(host, since);
        const asked = retryAfterMs(response.headers?.get?.("Retry-After")) ?? RATE_LIMITED_WAIT_MS;
        const waitMs = Math.max(asked, Math.min(lagWaits * RATE_LIMITED_WAIT_MS, MAX_LAG_WAIT_MS));
        if (now - since + waitMs > MAXLAG_PATIENCE_MS) {
          console.error(`refract: ${host} is still lagged; sending this request without maxlag.`);
          // Spent: until the wiki accepts a request again, each later one asks once and goes on.
          lagSince.set(host, Number.NEGATIVE_INFINITY);
          target = url;
          continue;
        }
        console.error(`refract: ${host} is lagged; waiting ${waitMs}ms before asking again...`);
        emitRunEvent({ type: "lag_wait", host, waitMs });
        await this.sleep(waitMs);
        continue;
      }
      if (RETRYABLE_API_ERRORS.has(code) && attempt < MAX_ATTEMPTS) {
        const waitMs = retryAfterMs(response.headers?.get?.("Retry-After")) ?? backoffMs(attempt);
        console.error(
          `refract: retrying request (attempt ${attempt + 1}/${MAX_ATTEMPTS}, API error ${code}, wait ${waitMs}ms)...`,
        );
        emitRunEvent({
          type: "retry",
          host: hostOf(target),
          attempt: attempt + 1,
          maxAttempts: MAX_ATTEMPTS,
          reason: `API error ${code}`,
          waitMs,
        });
        await this.sleep(waitMs);
        continue;
      }
      throw new MediaWikiApiError(code, error.info ?? "", target);
    }
  }

  private async fetch(url: string, retries = MAX_ATTEMPTS): Promise<Response> {
    let renewed = false;
    for (let attempt = 0; attempt < retries; attempt++) {
      // Before the rate limiter, so the wait for a token is not a slot spent.
      const token = await this.grant?.accessToken();
      const queuedMs = await this.rateLimiter.acquire();
      emitRunEvent({ type: "request", host: hostOf(url), queuedMs });
      const headers: Record<string, string> = {
        "User-Agent": this.userAgent,
        Accept: "application/json",
        "Accept-Encoding": "gzip",
      };
      const traceId = getRunTraceId();
      if (traceId) headers["X-Refract-Trace-Id"] = traceId;

      if (token) {
        headers.Authorization = `Bearer ${token}`;
      } else if (this.auth?.apiKey) {
        headers.Authorization = `Bearer ${this.auth.apiKey}`;
      } else if (this.auth?.apiUser && this.auth?.apiPassword) {
        const encoded = btoa(`${this.auth.apiUser}:${this.auth.apiPassword}`);
        headers.Authorization = `Basic ${encoded}`;
      }

      if (this.auth?.oauthClientId && this.auth?.oauthClientSecret) {
        headers["X-OAuth-Client-Id"] = this.auth.oauthClientId;
        headers["X-OAuth-Client-Secret"] = this.auth.oauthClientSecret;
      }

      let response: Response;
      try {
        response = await this.send(url, headers);
      } catch (err) {
        // A reset connection or a timeout says nothing about the request
        // itself, so it gets the same retries as a 503 instead of ending the run.
        if (attempt < retries - 1) {
          const waitMs = backoffMs(attempt);
          console.error(
            `refract: retrying request (attempt ${attempt + 2}/${retries}, ${describeFailure(err)}, wait ${waitMs}ms)...`,
          );
          emitRunEvent({
            type: "retry",
            host: hostOf(url),
            attempt: attempt + 2,
            maxAttempts: retries,
            reason: describeFailure(err),
            waitMs,
          });
          await this.sleep(waitMs);
          continue;
        }
        throw new Error(`MediaWiki API request failed for ${url}: ${describeFailure(err)}`);
      }

      if (response.ok) return response;

      // A token the wiki no longer accepts (revoked, or expired early): ask for a new one, once.
      if (response.status === 401 && token && this.grant && !renewed) {
        renewed = true;
        this.grant.invalidate(token);
        attempt--;
        continue;
      }

      if ((response.status === 429 || response.status >= 500) && attempt < retries - 1) {
        // Honour the server's Retry-After on a 503 as well as a 429; Wikimedia
        // sends one on both.
        const waitMs =
          retryAfterMs(response.headers?.get?.("Retry-After")) ??
          (response.status === 429 ? RATE_LIMITED_WAIT_MS : backoffMs(attempt));
        console.error(
          `refract: retrying request (attempt ${attempt + 2}/${retries}, status ${response.status}, wait ${waitMs}ms)...`,
        );
        emitRunEvent({
          type: "retry",
          host: hostOf(url),
          attempt: attempt + 2,
          maxAttempts: retries,
          reason: `status ${response.status}`,
          waitMs,
        });
        await this.sleep(waitMs);
        continue;
      }

      throw new Error(`MediaWiki API error: ${response.status} ${response.statusText} for ${url}`);
    }

    throw new Error(`MediaWiki API request failed after ${retries} retries for ${url}`);
  }

  /**
   * One request, holding a turn from the concurrency limit until its body has arrived, so a slow
   * download counts as in flight. Waits between attempts hold no turn.
   */
  private send(url: string, headers: Record<string, string>): Promise<Response> {
    // codeql[js/request-forgery] operator-chosen wiki URL
    const request = () => fetch(url, { headers, signal: AbortSignal.timeout(30000) });
    if (!this.concurrency) return request();
    return this.concurrency.run(async () => {
      const response = await request();
      if (!response.ok || typeof response.arrayBuffer !== "function") {
        await response.body?.cancel().catch(() => {});
        return response;
      }
      return new Response(await response.arrayBuffer(), {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    });
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async *revisions(pageTitle: string, options?: RevisionOptions): AsyncIterable<Revision> {
    yield* this.streamRevisions(pageTitle, options);
  }

  private mapRevision(raw: RawRevision, page: PageInfo): Revision {
    const content = raw.slots?.main?.content ?? "";
    return {
      revId: raw.revid,
      parentId: raw.parentid,
      contentAvailable: !raw.texthidden && typeof raw.slots?.main?.content === "string",
      ...hiddenFields(raw),
      pageId: page.pageId,
      pageTitle: page.title,
      timestamp: raw.timestamp,
      user: raw.userhidden ? undefined : raw.user,
      comment: raw.comment ?? "",
      content,
      size: raw.size,
      minor: raw.minor ?? false,
      ...flaggedActorClass(raw),
    };
  }

  private mapRevisionMetadata(raw: RawRevision, page: PageInfo): RevisionMetadata {
    return {
      revId: raw.revid,
      parentId: raw.parentid,
      ...hiddenFields(raw),
      pageId: page.pageId,
      pageTitle: page.title,
      timestamp: raw.timestamp,
      user: raw.userhidden ? undefined : raw.user,
      comment: raw.comment ?? "",
      size: raw.size,
      minor: raw.minor ?? false,
      sha1: raw.sha1,
      ...flaggedActorClass(raw),
    };
  }

  /**
   * Fetch lightweight revision metadata (without full wikitext) at up to 500
   * revisions per request (`rvlimit=500`), including MediaWiki's precomputed
   * `sha1` content digest. Scans multi-year histories (thousands of revisions)
   * roughly 10x–20x faster than content queries.
   */
  async fetchRevisionMetadata(pageTitle: string, options?: RevisionOptions): Promise<RevisionMetadata[]> {
    const metadata: RevisionMetadata[] = [];
    const perRequest = Math.min(options?.limit ?? MAX_REVISIONS_PER_REQUEST, MAX_REVISIONS_PER_REQUEST);
    let rvcontinue: string | undefined;
    let pageInfo: PageInfo | null = null;

    while (true) {
      const params = new URLSearchParams({
        action: "query",
        prop: "revisions",
        titles: pageTitle,
        rvprop: "ids|timestamp|flags|comment|size|user|sha1",
        rvlimit: String(perRequest),
        format: "json",
        formatversion: "2",
      });

      const isNewer = options?.direction === "newer";
      params.set("rvdir", isNewer ? "newer" : "older");

      if (options?.start && options?.end) {
        params.set("rvstart", formatTimestamp(isNewer ? options.start : options.end));
        params.set("rvend", formatTimestamp(isNewer ? options.end : options.start));
      } else if (options?.start) {
        params.set("rvstart", formatTimestamp(options.start));
      } else if (options?.end) {
        params.set("rvend", formatTimestamp(options.end));
      }
      if (options?.startRevId) {
        params.set("rvstartid", String(options.startRevId));
      }
      if (options?.endRevId) {
        params.set("rvendid", String(options.endRevId));
      }
      if (rvcontinue) {
        params.set("rvcontinue", rvcontinue);
      }

      const url = `${this.apiUrl}?${params.toString()}`;
      const data = await this.getJson<RevisionQueryResponse>(url);
      if (!data.query?.pages) break;

      for (const page of Object.values(data.query.pages)) {
        if (page.missing) continue;
        if (!pageInfo) {
          pageInfo = { pageId: page.pageid, title: page.title };
        }
        if (page.revisions) {
          for (const rev of page.revisions) {
            metadata.push(this.mapRevisionMetadata(rev, pageInfo));
          }
        }
      }

      if (data.continue?.rvcontinue) {
        rvcontinue = data.continue.rvcontinue;
        if (options?.limit !== undefined && metadata.length >= options.limit) break;
      } else {
        break;
      }
    }

    return options?.limit !== undefined ? metadata.slice(0, options.limit) : metadata;
  }

  /**
   * Hydrate full wikitext content for an arbitrary set of revision IDs using
   * MediaWiki's `revids=` batch parameter (up to 50 revision IDs per request)
   * with bounded concurrency and optional SHA-1 content deduplication.
   */
  async fetchRevisionsByIds(
    revIds: readonly number[],
    options?: {
      concurrency?: number;
      metadataByRevId?: ReadonlyMap<number, RevisionMetadata>;
    },
  ): Promise<Revision[]> {
    const uniqueIds = [...new Set(revIds)];
    if (uniqueIds.length === 0) return [];

    const metadataByRevId = options?.metadataByRevId;
    const sha1CanonicalRevId = new Map<string, number>();
    const idsToFetch: number[] = [];

    if (metadataByRevId) {
      for (const id of uniqueIds) {
        const meta = metadataByRevId.get(id);
        if (meta?.sha1) {
          const existing = sha1CanonicalRevId.get(meta.sha1);
          if (existing !== undefined) {
            continue;
          }
          sha1CanonicalRevId.set(meta.sha1, id);
        }
        idsToFetch.push(id);
      }
    } else {
      idsToFetch.push(...uniqueIds);
    }

    const fetchedByRevId = new Map<number, Revision>();
    await this.queryRevisionsById(
      idsToFetch,
      { rvprop: "content|ids|timestamp|flags|comment|size|user", rvslots: "main" },
      options?.concurrency,
      (raw, info) => fetchedByRevId.set(raw.revid, this.mapRevision(raw, info)),
    );

    const results: Revision[] = [];
    for (const id of uniqueIds) {
      const direct = fetchedByRevId.get(id);
      if (direct) {
        results.push(direct);
        continue;
      }
      const meta = metadataByRevId?.get(id);
      const canonicalId = meta?.sha1 ? sha1CanonicalRevId.get(meta.sha1) : undefined;
      const canonicalRev = canonicalId !== undefined ? fetchedByRevId.get(canonicalId) : undefined;
      if (meta && canonicalRev) {
        results.push({
          revId: meta.revId,
          parentId: meta.parentId,
          contentAvailable: canonicalRev.contentAvailable,
          ...(meta.hidden ? { hidden: meta.hidden } : {}),
          pageId: meta.pageId,
          pageTitle: meta.pageTitle,
          timestamp: meta.timestamp,
          user: meta.user,
          comment: meta.comment,
          content: canonicalRev.content,
          size: meta.size,
          minor: meta.minor,
          ...(meta.actorClass ? { actorClass: meta.actorClass } : {}),
        });
      }
    }

    results.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    return results;
  }

  /**
   * One section of each revision, from `rvsection`, keyed by revision ID:
   * section 0 is the lead, and sections after it are numbered in page order,
   * each with its subsections. Reads up to 50 revisions a request, as
   * `fetchRevisionsByIds` does. A revision without that section, whose text is
   * hidden, or that does not exist has no entry.
   */
  async fetchSections(revIds: readonly number[], section: number): Promise<Map<number, string>> {
    if (!Number.isInteger(section) || section < 0) {
      throw new RangeError(`section must be a non-negative integer, got ${section}`);
    }
    const contents = new Map<number, string>();
    await this.queryRevisionsById(
      [...new Set(revIds)],
      { rvprop: "ids|content", rvslots: "main", rvsection: String(section) },
      undefined,
      (raw) => {
        // A revision without the section comes back as `nosuchsection`, with no content.
        const content = raw.slots?.main?.content;
        if (typeof content === "string") contents.set(raw.revid, content);
      },
    );
    return contents;
  }

  /**
   * Each revision with the kind of account that made it (`actorClass`) and
   * that account's age at the edit (`accountAge`), never the account's name.
   *
   * An IP edit is known from its revision's flag or its user's form, and gets
   * no age. Every named account, temporary ones included, is looked up once in
   * `list=users` (`usprop=registration|groups`, 50 names a request): its group
   * says temporary, bot or registered, and its registration date gives the age.
   * Nothing about an account's activity is read. A missing account, or one with
   * no recorded registration, keeps what its revision's flags said and no age.
   * Returns new revisions in the same order; a failed request throws.
   */
  async annotateAccountClasses(revisions: readonly Revision[]): Promise<Revision[]> {
    const names = [
      ...new Set(revisions.flatMap((r) => (r.user && r.actorClass !== "ip" && !isIpAddress(r.user) ? [r.user] : []))),
    ].sort();
    const accounts = new Map<string, ReturnType<typeof classifyListedUser>>();
    const chunks: string[][] = [];
    for (let i = 0; i < names.length; i += USERS_PER_REQUEST) {
      chunks.push(names.slice(i, i + USERS_PER_REQUEST));
    }
    // The client's rate limiter and concurrency limit still apply; issuing the
    // chunks together avoids waiting for each round trip in turn.
    const responses = await Promise.all(
      chunks.map((chunk) => {
        const params = new URLSearchParams({
          action: "query",
          list: "users",
          ususers: chunk.join("|"),
          usprop: "registration|groups",
          format: "json",
          formatversion: "2",
        });
        return this.getJson<UsersQueryResponse>(`${this.apiUrl}?${params.toString()}`);
      }),
    );
    for (const data of responses) {
      for (const user of data.query?.users ?? []) accounts.set(user.name, classifyListedUser(user));
    }

    return revisions.map((rev) => {
      if (!rev.user) return rev;
      if (rev.actorClass === "ip" || isIpAddress(rev.user)) {
        const { accountAge: _age, ...rest } = rev;
        return { ...rest, actorClass: "ip" as const };
      }
      const account = accounts.get(rev.user);
      const actorClass = account?.actorClass ?? rev.actorClass;
      const accountAge = account?.registration ? accountAgeAt(account.registration, rev.timestamp) : undefined;
      return {
        ...rev,
        ...(actorClass ? { actorClass } : {}),
        ...(accountAge ? { accountAge } : {}),
      };
    });
  }

  /**
   * The page a title names, after following redirects and normalizing it
   * ("UK" → United Kingdom), with its page ID and namespace number. Null when
   * the page does not exist, the title is invalid, or it names a special page
   * or another wiki.
   */
  async resolveTitle(title: string): Promise<ResolvedTitle | null> {
    // `titles` takes a |-separated list; a title cannot contain one.
    if (title.includes("|")) return null;
    const params = new URLSearchParams({
      action: "query",
      titles: title,
      redirects: "1",
      format: "json",
      formatversion: "2",
    });
    const data = await this.getJson<TitleQueryResponse>(`${this.apiUrl}?${params.toString()}`);
    const page = data.query?.pages?.[0];
    if (!page || page.missing || page.invalid || page.pageid === undefined || page.ns === undefined) return null;
    return { pageId: page.pageid, title: page.title, ns: page.ns };
  }

  /**
   * The revision that was live at a moment, the last one made at or before
   * it, with up to `around` revisions either side, each with `sha1` and size
   * so a caller can tell whether the live one was a state soon reverted
   * (`findRevertedStates`). `title` is read as given; resolve a redirect with
   * `resolveTitle` first. Two requests.
   */
  async revisionAt(title: string, isoDateTime: string, options?: { around?: number }): Promise<RevisionAtResult> {
    const moment = new Date(isoDateTime);
    if (Number.isNaN(moment.getTime())) throw new RangeError(`Not a date-time: ${isoDateTime}`);
    const around = options?.around ?? 10;
    if (!Number.isInteger(around) || around < 0) {
      throw new RangeError(`around must be a non-negative integer, got ${around}`);
    }

    const [revision = null, ...earlier] = await this.fetchRevisionMetadata(title, {
      start: moment,
      direction: "older",
      limit: around + 1,
    });
    let after: RevisionMetadata[] = [];
    if (around > 0) {
      // From the live revision's own position, so a revision made in the same
      // second as it is still read; or from the moment, when none was live.
      const later = await this.fetchRevisionMetadata(title, {
        ...(revision ? { startRevId: revision.revId } : { start: moment }),
        direction: "newer",
        limit: around + 1,
      });
      after = later.filter((m) => m.revId !== revision?.revId).slice(0, around);
    }
    return { revision, before: earlier.reverse(), after };
  }

  /**
   * `prop=revisions` for `revIds`, 50 to a request, with at most `concurrency`
   * requests in flight (default 3), calling `visit` with each revision returned.
   */
  private async queryRevisionsById(
    revIds: readonly number[],
    params: Record<string, string>,
    concurrency: number | undefined,
    visit: (raw: RawRevision, page: PageInfo) => void,
  ): Promise<void> {
    const batches: number[][] = [];
    for (let i = 0; i < revIds.length; i += MAX_REVIDS_PER_REQUEST) {
      batches.push(revIds.slice(i, i + MAX_REVIDS_PER_REQUEST));
    }

    // Wikimedia asks API clients to keep at most 3 requests in flight
    // (https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits).
    const workers = Math.max(1, Math.min(concurrency ?? 3, 8));
    let cursor = 0;
    const runWorker = async () => {
      while (cursor < batches.length) {
        const batch = batches[cursor++];
        const query = new URLSearchParams({
          action: "query",
          prop: "revisions",
          revids: batch.join("|"),
          ...params,
          format: "json",
          formatversion: "2",
        });
        const data = await this.getJson<RevisionQueryResponse>(`${this.apiUrl}?${query.toString()}`);
        for (const page of Object.values(data.query?.pages ?? {})) {
          if (page.missing || !page.revisions) continue;
          const info: PageInfo = { pageId: page.pageid, title: page.title };
          for (const raw of page.revisions) visit(raw, info);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(workers, batches.length) }, () => runWorker()));
  }

  /**
   * Ingest a multi-year revision history without the small-window bottleneck:
   * 1. Scans 100% of revision metadata in the date range at 500 revisions/request.
   * 2. Computes full-history telemetry (monthly velocity, SHA-1 & summary reverts,
   *    pseudonymous actor revert pairs) across every revision in the window.
   * 3. Selects stratified longitudinal checkpoints + high-signal structural/revert
   *    revisions across the entire time span and hydrates their content in parallel batches.
   */
  async fetchLongitudinalHistory(
    pageTitle: string,
    options?: LongitudinalHistoryOptions,
  ): Promise<LongitudinalHistoryResult> {
    const limit = options?.maxMetadataRevisions;
    // One row past the limit tells a history that was cut short from one
    // that happens to be exactly that long.
    const fetched = await this.fetchRevisionMetadata(pageTitle, {
      start: options?.start,
      end: options?.end,
      startRevId: options?.startRevId,
      endRevId: options?.endRevId,
      direction: options?.direction ?? "older",
      ...(limit !== undefined ? { limit: limit + 1 } : {}),
    });
    const truncated = limit !== undefined && fetched.length > limit;
    const metadata = truncated ? fetched.slice(0, limit) : fetched;

    const sortedMeta = [...metadata].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    const telemetry = computeFullHistoryTelemetry(sortedMeta);
    const excludeOption = options?.excludeRevertedStates ?? true;
    const selection = selectLongitudinalRevisionsWithExclusions(sortedMeta, options?.maxContentRevisions ?? 120, {
      excludeRevertedStates: excludeOption,
      timeCoverage: options?.timeCoverage,
    });
    const metadataByRevId = new Map(sortedMeta.map((m) => [m.revId, m]));
    const revisions = await this.fetchRevisionsByIds(
      selection.selected.map((m) => m.revId),
      {
        concurrency: options?.concurrency ?? 3,
        metadataByRevId,
      },
    );

    return {
      metadata: sortedMeta,
      selectedMetadata: selection.selected,
      revisions,
      telemetry,
      coverage: {
        metadataRevisions: sortedMeta.length,
        truncated,
        ...(limit !== undefined ? { maxMetadataRevisions: limit } : {}),
        direction: options?.direction ?? "older",
        revertedStatesExcluded: selection.revertedStates.size,
        ...(selection.rules
          ? {
              revertedStateWindowHours: selection.rules.windowHours,
              revertedStateNearRestorations: selection.rules.nearRestorations,
            }
          : {}),
      },
    };
  }
}
