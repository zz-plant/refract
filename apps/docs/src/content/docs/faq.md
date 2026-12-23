---
title: "Troubleshooting / FAQ"
description: "Wikimedia allows a client named only by its User-Agent 200 requests a minute, counted across all its wikis and APIs…"
---

## Rate limits

Wikimedia allows a client named only by its User-Agent 200 requests a minute, counted across all its wikis and APIs ([rate limits](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits)). On those wikis Refract sends at most 180 a minute, counted across every page and wiki a command reads, and at most one every 100 ms: up to 180 requests go out in about 18 seconds, and a longer run waits for the next minute. Any other MediaWiki wiki gets the 100 ms spacing alone. A `429` or `5xx` is retried up to three times after the server's `Retry-After`, or after five seconds when a `429` names no wait. To see each wait and retry as it happens, add `--progress text` ([Watching a run](cli.md#watching-a-run)). If you still see `429 Too Many Requests`, wait a few minutes before retrying: Wikimedia rate-limits by client, and a shared IP (a CI runner, a cloud host) can exhaust it for everyone on it. The CLI and the MCP server also send `maxlag=5`, the setting Wikimedia suggests for unattended tools: when the wiki's databases are more than five seconds behind, it refuses the request and Refract waits for it to catch up. After five minutes of refusals from one wiki, Refract sends its requests without `maxlag` until one succeeds, so a lagging wiki slows a run and does not fail it. `--maxlag` or `REFRACT_MAXLAG` changes the number, and `off` stops sending it. Say who is running Refract with `--user-agent` or `REFRACT_USER_AGENT` ([global options](cli.md#global-options)): Wikimedia's [User-Agent policy](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy) asks for the operator's contact, and without one the CLI sends Refract's. `-c` / `--cache` avoids re-fetching, but needs `@refract-org/persistence`, which is only available from a source checkout.

## "Page too large" errors

Without `--from`, `--to` or `--since`, `detailed` and `forensic` analysis reads a page's whole history. For a page with thousands of revisions that is slow and can exhaust memory. Scope the run:

```bash
# The latest 20 revisions
refract analyze "Earth" --depth brief --json

# One revision range
refract analyze "Earth" --from <revId> --to <revId> --json
```

`--from` alone reads from that revision to the newest one.

## Authentication errors

| Error | Likely cause | Fix |
|-------|-------------|-----|
| `401 Unauthorized` | Missing or invalid `--api-key` | Check the API token is correct |
| `403 Forbidden` | Token lacks permission | Verify token scope with wiki admin |
| Connection refused | Wrong API URL | Ensure URL ends in `/api.php` |

## Private wikis

For private or authenticated MediaWiki instances, provide credentials:

```bash
refract analyze "Page" \
  --api https://internal.wiki/api.php \
  --api-key <token>
```

Supported auth methods: bearer token (`--api-key`) and basic auth (`--api-user` + `--api-password`). An OAuth2 access token obtained elsewhere is passed as `--api-key`; with `REFRACT_WIKI_CLIENT_ID` and `REFRACT_WIKI_CLIENT_SECRET` set, Refract fetches and renews one itself. `refract diff` takes no auth flags.

## Cache issues

If results seem stale, clear the cache:

```bash
rm -rf ~/.wikihistory/
```

Or use `--cache-dir` to point at a fresh location. The default cache directory is `~/.wikihistory/`. It also holds `refract cron` observations, so removing it resets cron's baseline.

The revision cache is read back only for a fixed `--from … --to` range on English Wikipedia. Open ranges, and every run with `--api`, fetch from the wiki each time.

Before reusing a cached range, Refract asks the wiki what it still shows of those revisions, without downloading their text. Text, summaries and names that administrators have hidden since are removed from the cache as well as the output, and the hiding is reported as a [`revision_hidden`](events.md#hidden-revisions) event. A revision the wiki no longer has is dropped from the cache and the range is fetched again.

## No events produced

If `refract analyze` returns no events, the page may not have changed in the requested revision range. Try expanding the range or removing `--from`/`--to` to fetch the most recent revisions.

## Cross-wiki diff returns no results

`refract diff` compares a topic across two or more MediaWiki instances. Each wiki must have a page with the given title, and redirects are not followed. A wiki without the page is not an error: its column shows zeros. Verify:

```bash
refract analyze "Topic" --api <wiki-a-url>
refract analyze "Topic" --api <wiki-b-url>
```

## Performance and scaling

### How many revisions per page?

All three depths run the same analyzers, so analysis time per revision is similar.
`brief` is faster in practice because it reads only the latest 20 revisions unless you
give a range. `forensic` writes both revisions' full wikitext into every event, which
makes its output tens of times larger than `detailed`. With `--pages-file`, four pages
are analyzed in parallel by default (`--batch-concurrency`).

### Memory usage

Memory is proportional to revision count, not revision size. Each revision's wikitext
is held in memory during diff comparison, then discarded. A page with 500 revisions at
`detailed` depth uses ~200 MB peak memory. For very large pages (5,000+ revisions),
use `--from` / `--to` to paginate into batches of ~500 revisions.

### When to paginate

Use `--from` / `--to` or `--since` when:
- The page has more than 1,000 revisions
- You need faster processing (narrower ranges process faster)
- You're running on a resource-constrained machine
- You want to process the page in parallel across multiple ranges

For batch processing many pages, use `--pages-file`:

```bash
refract analyze --pages-file topics.txt --depth brief
```

Batch mode prints per-page event counts, not the events. For the events, run `analyze --json` or `export` per page.

### Cache behavior

With `-c` under Bun in a source checkout, the cache stores fetched revisions in `~/.wikihistory/` (default: `~/.wikihistory/refract.db`). Under Node, `-c` prints `Cache write failed` and the run continues uncached. Each revision costs
~2–10 KB of disk space. A page with 500 revisions uses ~5 MB of cache. The cache is
persistent — clear it with `rm -rf ~/.wikihistory/` when disk space is tight.

### API rate limits

The limits Refract keeps to are under [Rate limits](#rate-limits) above. Library users
set them on `MediaWikiClient`: `minDelayMs` for the spacing, and `requestsPerMinute` for
the minute's allowance, which defaults to 180 shared by every client of a Wikimedia wiki
and to none elsewhere. A client signed in as an account Wikimedia allows more (2,000 a minute for an
established editor) can raise it: `auth: { clientCredentials }` signs in, and the CLI
reads the consumer from `REFRACT_WIKI_CLIENT_ID` and `REFRACT_WIKI_CLIENT_SECRET` and the
rate from `--requests-per-minute`. `maxlag`
is off for library users until they choose it. Set on one `MediaWikiClient`, a third refusal
in a row throws; set for every client with `setDefaultMaxlag`, refusals are waited out the way
the CLI does. For non-Wikipedia MediaWiki
instances, rate limits vary. If you hit 429 errors consistently, increase poll intervals
or contact the wiki's administrator.
