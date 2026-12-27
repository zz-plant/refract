---
title: "Troubleshooting / FAQ"
description: "Help with rate limits, large pages, sign-in errors, stale results, and runs that come back empty."
---

Help with rate limits, large pages, sign-in errors, stale results, and runs that come back empty.

## Rate limits

If you see `429 Too Many Requests`, wait a few minutes and try again. Wikimedia limits requests by client, so on a shared IP (a CI runner, a cloud host) someone else may have used up the allowance.

**How fast it goes.** Wikimedia allows 200 requests a minute from a client that isn't signed in, counted across all its wikis and APIs ([rate limits](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits)). Refract stays under that, with at most 180 a minute across every page and wiki in a command, and at most one every 100 ms. A short run can use its 180 in about 18 seconds, and a longer one pauses until the next minute. On any other MediaWiki wiki, only the 100 ms spacing applies.

**Retries.** A `429` or `5xx` is retried up to three times, after the wait in the server's `Retry-After`, or after five seconds when a `429` doesn't give one. To watch the waits and retries as they happen, add `--progress text` ([Watching a run](cli.md#watching-a-run)).

**When Wikimedia is busy.** The CLI and the MCP server send `maxlag=5`, the setting Wikimedia suggests for unattended tools. If the wiki's databases are more than five seconds behind, requests are turned away and the run waits for them to catch up. After five minutes of that on one wiki, requests go out without `maxlag` until one succeeds, so a slow wiki delays your run but doesn't fail it. Change the number with `--maxlag` or `REFRACT_MAXLAG`, or set it to `off`.

**Add your contact details.** Wikimedia's [User-Agent policy](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy) asks for the contact of whoever is running a tool. Set yours with `--user-agent` or `REFRACT_USER_AGENT` ([global options](cli.md#global-options)). Otherwise the CLI sends Refract's.

**Fetching less.** `-c` / `--cache` saves you from fetching the same revisions twice. It needs Node.js 22.5+ or Bun (for `node:sqlite`); the published `@refract-org/persistence` package is an optional dependency of the CLI.

## "Page too large" errors

Without `--from`, `--to` or `--since`, `detailed` and `forensic` analysis reads a page's whole history. For a page with thousands of revisions, that's slow and can run out of memory. Give it less to read:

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

You can sign in with a bearer token (`--api-key`) or basic auth (`--api-user` and `--api-password`). If you already have an OAuth2 access token, pass it as `--api-key`. Or set `REFRACT_WIKI_CLIENT_ID` and `REFRACT_WIKI_CLIENT_SECRET`, and the token is fetched and renewed for you. `refract diff` takes no auth flags.

## Cache issues

If results seem stale, clear the cache:

```bash
rm -rf ~/.wikihistory/
```

Or use `--cache-dir` to start fresh somewhere else. The default is `~/.wikihistory/`. That folder also holds the results `refract cron` compares against, so after you delete it, cron's next run starts from a new baseline.

The cache is only used for a fixed `--from … --to` range on English Wikipedia. Open ranges, and every run with `--api`, fetch from the wiki each time.

Before a cached range is reused, it's checked against the wiki, without downloading the text again. If administrators have hidden any text, summaries or names since, those are removed from both the cache and the output, and you'll see a [`revision_hidden`](events.md#hidden-revisions) event. If a revision is gone from the wiki, it's dropped from the cache and the range is fetched again.

## No events produced

If `refract analyze` returns no events, the page may not have changed in the range you asked for. Try a wider range, or remove `--from`/`--to`.

## Cross-wiki diff returns no results

`refract diff` needs a page with exactly that title on each wiki, and it doesn't follow redirects. If a wiki doesn't have the page, you'll see a column of zeros instead of an error. Check each one:

```bash
refract analyze "Topic" --api <wiki-a-url>
refract analyze "Topic" --api <wiki-b-url>
```

## Performance and scaling

### How many revisions per page?

All three depths take about the same time per revision. `brief` is faster in practice
because it only reads the latest 20 revisions unless you give a range. `forensic` puts
both revisions' full wikitext into every event, so its output is tens of times larger
than `detailed`. With `--pages-file`, four pages are analyzed at a time by default
(`--batch-concurrency`).

### Memory usage

Memory use depends on how many revisions there are more than how long they are. Each
revision's text is dropped once it's been compared. A page with 500 revisions at
`detailed` depth peaks at about 200 MB. For very large pages (5,000+ revisions), use
`--from` / `--to` to work through about 500 revisions at a time.

### When to split up a page

Use `--from` / `--to` or `--since` when:
- The page has more than 1,000 revisions
- You want results sooner
- Your machine is short on memory
- You want to run several ranges in parallel

To run many pages at once, use `--pages-file`:

```bash
refract analyze --pages-file topics.txt --depth brief
```

This prints a count of events for each page. For the events themselves, run `analyze --json` or `export` on one page at a time.

### Cache behavior

With `-c` on Node.js 22.5+ or Bun, revisions are saved in `~/.wikihistory/refract.db`
by default. Node.js 20 has no built-in SQLite, so `-c` reports that caching needs Node
22.5+ or Bun and the run carries on without a cache. Each revision takes about 2–10 KB of
disk space, so a page with 500 revisions uses about 5 MB. The cache stays until you clear
it with `rm -rf ~/.wikihistory/`.

### API rate limits

The CLI's limits are under [Rate limits](#rate-limits) above. If you use the library, set
them on `MediaWikiClient`: `minDelayMs` for the spacing, and `requestsPerMinute` for the
number per minute. On Wikimedia's wikis that defaults to 180, shared by every client, and
elsewhere there's no default.

If your account is allowed more (Wikimedia gives an established editor 2,000 a minute),
you can raise it. In the library, sign in with `auth: { clientCredentials }`. In the CLI,
set `REFRACT_WIKI_CLIENT_ID` and `REFRACT_WIKI_CLIENT_SECRET`, and give the rate with
`--requests-per-minute`.

In the library, `maxlag` is off unless you turn it on. If you set it on one
`MediaWikiClient`, a third refusal in a row throws. If you set it for every client with
`setDefaultMaxlag`, the requests wait the way the CLI's do.

Other MediaWiki wikis have their own limits. If you keep getting 429 errors, check less
often or contact the wiki's administrator.
