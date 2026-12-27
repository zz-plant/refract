import type { DiffResult, EvidenceEvent, Revision } from "@refract-org/evidence-graph";
import type { ClientCredentials } from "./client-credentials.js";
import type { ProtectionLevel, ProtectionReasonCategory } from "./protection-log.js";

/**
 * Source-agnostic interface for knowledge repositories.
 * Implement this to add support for non-MediaWiki sources
 * (GitHub, Fandom, etc.).
 */
export interface KnowledgeSource {
  /** Unique identifier for this source (e.g., "mediawiki", "github") */
  readonly sourceId: string;

  /** Human-readable name */
  readonly sourceName: string;

  /** Fetch entity histories from this source */
  fetchEntities(query: SourceQuery): Promise<SourceEntity[]>;

  /** Fetch revision history for a specific entity */
  fetchRevisions(entityId: string, options?: RevisionOptions): Promise<Revision[]>;

  /** Fetch diff between two revisions (if supported) */
  fetchDiff?(fromRevId: number, toRevId: number): Promise<DiffResult>;
}

export interface SourceQuery {
  /** Search term or entity identifier */
  query: string;
  /** Maximum results to return */
  limit?: number;
  /** Filter by entity type */
  type?: string;
  /** Time range filter */
  start?: Date;
  end?: Date;
}

export interface SourceEntity {
  /** Source-specific entity ID */
  entityId: string;
  /** Human-readable title/name */
  title: string;
  /** Source type (e.g., "page", "trial", "paper", "commit") */
  type: string;
  /** When this entity was last modified */
  lastModified?: Date;
  /** Source-specific metadata */
  metadata?: Record<string, unknown>;
}

/**
 * Adapter that normalizes a third-party source into Refract's event model.
 * Implement this to make a new source emit EvidenceEvents.
 */
export interface SourceAdapter extends KnowledgeSource {
  /** Normalize fetched data into EvidenceEvents */
  toEvents(entities: SourceEntity[], revisions: Revision[]): Promise<EvidenceEvent[]>;
}

export interface AuthConfig {
  apiKey?: string;
  apiUser?: string;
  apiPassword?: string;
  /** Sent as the `X-OAuth-Client-Id` header to a gateway that reads it. Not an OAuth sign-in. */
  oauthClientId?: string;
  /** Sent as the `X-OAuth-Client-Secret` header to a gateway that reads it. Not an OAuth sign-in. */
  oauthClientSecret?: string;
  /** An OAuth 2 consumer to sign in with through the client-credentials flow. */
  clientCredentials?: ClientCredentials;
}

export interface RevisionFetcher {
  fetchRevisions(pageTitle: string, options?: RevisionOptions): Promise<Revision[]>;
}

export interface RevisionSource {
  revisions(pageTitle: string, options?: RevisionOptions): AsyncIterable<Revision>;
}

export interface DiffFetcher {
  fetchDiff(fromRevId: number, toRevId: number): Promise<DiffResult>;
}

export interface MoveFetcher {
  fetchPageMoves(pageTitle: string): Promise<PageMove[]>;
}

export interface ProtectionLogEvent {
  logId: number;
  pageTitle: string;
  timestamp: string;
  comment: string;
  /** "move_prot": the protection moved with the page to its new title. */
  action: "protect" | "unprotect" | "modify" | "move_prot";
  /**
   * The edit protection the entry set (the create protection for a page
   * protected from being created), from the entry's details, or else from the
   * `[edit=…]` list older entries carry in their description or comment.
   * Absent for an unprotection, a move-only protection, or a level not
   * recognized. See `ProtectionLevel`.
   */
  level?: ProtectionLevel;
  /**
   * When the protection in `level` was due to end: an ISO time, or null for
   * none ("infinite"). Absent when the entry gives no expiry, as most entries
   * before 2008 don't, or sets no level. An earlier entry's expiry can be cut
   * short by a later entry; see `protectionPeriods` in
   * `@refract-org/analyzers`.
   */
  expiry?: string | null;
  /**
   * What kind of reason the administrator wrote, from the policy the comment
   * links or else its wording. A category of the comment, not a finding about
   * the page. See `ProtectionReasonCategory`.
   */
  reasonCategory: ProtectionReasonCategory;
}

export interface PageMove {
  oldTitle: string;
  newTitle: string;
  timestamp: string;
  revId: number;
  comment: string;
}

export interface RevisionOptions {
  limit?: number;
  start?: Date;
  end?: Date;
  direction?: "newer" | "older";
  startRevId?: number;
  endRevId?: number;
}

export { accountAgeAt, classifyListedUser, isIpAddress, type ListedUser } from "./account-class.js";
export { sourceAttribution } from "./attribution.js";
export {
  type ClientCredentials,
  ClientCredentialsGrant,
  setDefaultClientCredentials,
  tokenBelongsOn,
  tokenUrlFor,
  WIKIMEDIA_TOKEN_URL,
} from "./client-credentials.js";
export { type DocumentFormat, documentFormatOf, normalizeDocument } from "./document-format.js";
export { GitRevisionSource, type GitRevisionSourceOptions } from "./git-source.js";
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
export { MediaWikiClient } from "./mediawiki-client.js";
export type {
  ExternalLinkUsage,
  LanguageLink,
  ResolvedTitle,
  RevisionAtResult,
  SiteInfo,
} from "./mediawiki-responses.js";
export { MediaWikiApiError, retryAfterMs } from "./mediawiki-retry.js";
export type { ProtectionLevel, ProtectionReasonCategory } from "./protection-log.js";
export { protectionExpiry, protectionLevel, protectionReasonCategory } from "./protection-log.js";
export { ConcurrencyLimit, MinuteBudget, RateLimiter } from "./rate-limiter.js";
export { findRevertedStates, type RevertedStateOptions } from "./reverted-states.js";
export type { RevisionMetadata } from "./revision-metadata.js";
export {
  emitRunEvent,
  getRunTraceId,
  hasRunEventListeners,
  onRunEvent,
  type RunEvent,
  type RunEventBody,
  type RunEventListener,
  setRunTraceId,
} from "./run-events.js";
export { SnapshotDirectorySource, type SnapshotItem, snapshotTimestamp } from "./snapshot-source.js";
export type { StreamClientOptions, StreamEvent } from "./stream-client.js";
export { WikimediaStreamClient } from "./stream-client.js";
export {
  type RawVisibilityLogEntry,
  type VisibilityLogEvent,
  visibilityLogEvent,
} from "./visibility-log.js";
export { WaybackRevisionSource, type WaybackSourceOptions } from "./wayback-source.js";
export type {
  PageToEntityMap,
  WikidataClaim,
  WikidataEntity,
  WikidataStatementChange,
  WikidataStatementHistory,
  WikidataStatementRecord,
  WikidataStatementTransition,
  WikidataValue,
} from "./wikidata-mapper.js";
export {
  diffWikidataStatements,
  fetchWikidataEntity,
  fetchWikidataId,
  mapPagesToEntities,
  mapPageToEntity,
  parseWikidataEntity,
  wikidataEntityToEvents,
  wikidataStatementHistory,
} from "./wikidata-mapper.js";
export {
  DEFAULT_USER_AGENT,
  defaultMaxlag,
  defaultUserAgent,
  isWikimediaUrl,
  MAXLAG_PATIENCE_MS,
  setDefaultMaxlag,
  setDefaultUserAgent,
  setWikimediaRequestsPerMinute,
  WIKIMEDIA_MAX_CONCURRENT,
  WIKIMEDIA_REQUESTS_PER_MINUTE,
} from "./wikimedia.js";
export { type DumpChunks, revisionsFromDumpStream, XmlDumpRevisionSource } from "./xml-dump-source.js";
