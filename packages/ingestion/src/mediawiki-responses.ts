/** What the MediaWiki Action API returns, and the helpers that read it for `MediaWikiClient`. */

import type { ActorClass, DiffLine, HiddenField } from "@refract-org/evidence-graph";
import type { ListedUser } from "./account-class.js";
import type { RevisionMetadata } from "./revision-metadata.js";

export interface RawRevision {
  revid: number;
  parentid: number;
  texthidden?: boolean;
  timestamp: string;
  comment: string;
  commenthidden?: boolean;
  size: number;
  minor?: boolean;
  user?: string;
  userhidden?: boolean;
  /** A logged-out edit shown by its IP address. */
  anon?: boolean;
  /** An edit by a temporary account. */
  temp?: boolean;
  sha1?: string;
  /** Sent in place of `sha1` when the text is hidden. */
  sha1hidden?: boolean;
  slots?: {
    main?: {
      content?: string;
      /** Where `rvslots` puts `texthidden`. */
      texthidden?: boolean;
    };
  };
}

/** Which parts of a revision the wiki says are hidden, for the parts its request asked about. */
export function hiddenFields(raw: RawRevision): { hidden?: HiddenField[] } {
  const hidden: HiddenField[] = [];
  if (raw.texthidden || raw.sha1hidden || raw.slots?.main?.texthidden) hidden.push("text");
  if (raw.commenthidden) hidden.push("summary");
  if (raw.userhidden) hidden.push("editor");
  return hidden.length > 0 ? { hidden } : {};
}

/** What a revision's own flags say about its account: an IP edit or a temporary account, else nothing. */
export function flaggedActorClass(raw: RawRevision): { actorClass?: ActorClass } {
  if (raw.userhidden) return {};
  if (raw.anon) return { actorClass: "ip" };
  if (raw.temp) return { actorClass: "temporary" };
  return {};
}

export interface UsersQueryResponse {
  query?: { users?: ListedUser[] };
}

export interface RevisionQueryResponse {
  query?: {
    pages?: Record<
      string,
      {
        pageid: number;
        title: string;
        revisions?: RawRevision[];
        missing?: string;
      }
    >;
  };
  continue?: {
    rvcontinue: string;
  };
}

export interface TitleQueryResponse {
  query?: {
    pages?: Array<{ pageid?: number; ns?: number; title: string; missing?: boolean; invalid?: boolean }>;
  };
}

/** A page a title resolved to: see `MediaWikiClient.resolveTitle`. */
export interface ResolvedTitle {
  pageId: number;
  /** The page's title after redirects and normalization. */
  title: string;
  /** Namespace number: 0 for articles, 1 for their talk pages. */
  ns: number;
}

/** See `MediaWikiClient.revisionAt`. */
export interface RevisionAtResult {
  /** The last revision made at or before the moment. Null when the page had none yet, or does not exist. */
  revision: RevisionMetadata | null;
  /** Up to `around` revisions before `revision`, oldest first. */
  before: RevisionMetadata[];
  /** Up to `around` revisions after `revision` (after the moment, when it is null), oldest first. */
  after: RevisionMetadata[];
}

export interface LogEventResponse {
  query?: {
    logevents?: {
      logid: number;
      title: string;
      timestamp: string;
      comment: string;
      params?: {
        target_title: string;
      };
    }[];
  };
}

/** One page's link to a URL, as `list=exturlusage` reports it. */
export interface ExternalLinkUsage {
  pageId: number;
  namespace: number;
  title: string;
  url: string;
}

export interface ExternalLinkUsageResponse {
  continue?: Record<string, string | number>;
  query?: { exturlusage?: Array<{ pageid: number; ns: number; title: string; url: string }> };
}

/** One interlanguage link: the other edition's interwiki prefix, such as "ru", and the page's title there. */
export interface LanguageLink {
  lang: string;
  title: string;
}

export interface SiteInfo {
  /** Content language code, such as "ru". */
  lang: string;
  /** Database name, such as "ruwiki". */
  wikiId: string;
  siteName: string;
}

export interface LanguageLinkResponse {
  continue?: Record<string, string | number>;
  query?: { pages?: Array<{ title: string; langlinks?: Array<{ lang: string; title: string }> }> };
}

export interface SiteInfoResponse {
  query?: { general?: { lang: string; wikiid: string; sitename: string } };
}

export interface CompareResponse {
  compare?: {
    fromrevid: number;
    torevid: number;
    fromsize: number;
    tosize: number;
    "*"?: string;
  };
}

export function formatTimestamp(date: Date): string {
  const iso = date.toISOString();
  return `${iso.slice(0, -5)}Z`;
}

export function parseUnifiedDiff(diffText: string): DiffLine[] {
  const lines: DiffLine[] = [];
  const textLines = diffText.split("\n");

  let fromLine = 0;
  let toLine = 0;

  for (const line of textLines) {
    if (line.startsWith("@@")) {
      const match = line.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (match) {
        fromLine = parseInt(match[1], 10);
        toLine = parseInt(match[2], 10);
      }
      continue;
    }

    if (line.startsWith("---") || line.startsWith("+++")) {
      continue;
    }

    if (line.startsWith(" ")) {
      lines.push({ type: "unchanged", content: line.slice(1), lineNumber: toLine });
      fromLine++;
      toLine++;
    } else if (line.startsWith("-")) {
      lines.push({ type: "removed", content: line.slice(1), lineNumber: fromLine });
      fromLine++;
    } else if (line.startsWith("+")) {
      lines.push({ type: "added", content: line.slice(1), lineNumber: toLine });
      toLine++;
    }
  }

  return lines;
}
