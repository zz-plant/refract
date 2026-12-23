# @refract-org/ingestion

Revision-history adapters — MediaWiki APIs, Git repositories, snapshot archives, the Wayback Machine. Each yields a history as an async iterable of `Revision`s.

```bash
bun add @refract-org/ingestion
```

## Exports

### Interfaces

- `RevisionFetcher` — fetch revisions by page title
- `RevisionSource` — async iterable revision stream
- `DiffFetcher` — fetch diff between two revisions

### Revision sources (0.3.2+)

All implement `RevisionSource`, so each composes with the analyzers the way the MediaWiki source does.

- `MediaWikiClient` — MediaWiki API client with pagination, retry and error handling; on Wikimedia's wikis, at most 180 requests a minute across every client in the process (`requestsPerMinute` sets a client's own)
- `GitRevisionSource` — a file's `git log --follow`, each commit as a revision; `normalize: true` puts HTML and Markdown in the form the analyzers read
- `SnapshotDirectorySource` — a directory of timestamped snapshot files (`.gz` decompressed), or an explicit list in memory; `normalize: true` as above
- `WaybackRevisionSource` — a URL's Internet Archive captures, via the CDX server, rate-limited (250ms by default)
- `XmlDumpRevisionSource` — a MediaWiki XML export or dump: a path (`.gz` and `.bz2` decompressed as read) or a stream of its bytes. Files over 256 MB, compressed files and streams are read one revision at a time; `revisionsFromDumpStream` is the reader on its own

### Utilities

- `normalizeDocument`, `documentFormatOf` — HTML and Markdown text with headings as wikitext sections and markup dropped, deterministically
- `RateLimiter`, `MinuteBudget` — spacing between requests, and a requests-a-minute allowance several limiters can share
- `WikimediaStreamClient` — live edit stream (EventStreams)
- `MediaWikiApiError`, `retryAfterMs` — error handling for API failures (`maxlag`, `ratelimited`, `readonly` are retried; anything else throws)
- `setDefaultUserAgent`, `defaultUserAgent`, `DEFAULT_USER_AGENT` — the `User-Agent` clients send when given none; set your deployment's name and contact once
- `isWikimediaUrl`, `WIKIMEDIA_REQUESTS_PER_MINUTE`, `setWikimediaRequestsPerMinute` — which wikis share Wikimedia's rate limit, the allowance kept to there, and how to raise it for an account allowed more
- `ClientCredentialsGrant`, `setDefaultClientCredentials`, `tokenUrlFor`, `tokenBelongsOn`, `WIKIMEDIA_TOKEN_URL` — OAuth 2 client-credentials sign-in: `auth: { clientCredentials: { clientId, clientSecret } }` on `MediaWikiClient` fetches and renews a short-lived token, sent only to the wiki that issued it
- `sourceAttribution(pageTitle, apiUrl?)`: the credit a page's text needs when it is reused: title, links to the page and its history, and the license for the Wikimedia projects that use one throughout; for any other wiki the license is left out
- `MediaWikiClient.fetchVisibilityLogs(pageTitle)`: the page's public log of revisions hidden and shown again, without who did it. Revisions carry `hidden` (`text`, `summary`, `editor`) when the wiki marks parts of them hidden
- `setDefaultMaxlag(seconds)`: a `maxlag` for every client that does not set its own; refusals are waited out for up to five minutes, then requests go without it. Unset by default

```ts
import { GitRevisionSource, MediaWikiClient, RateLimiter } from "@refract-org/ingestion";
import type { RevisionFetcher, RevisionOptions } from "@refract-org/ingestion";
```

[Refract](https://github.com/refract-org/refract) · [Docs](https://zz-plant.github.io/refract/) · [npm](https://www.npmjs.com/package/@refract-org/ingestion)
