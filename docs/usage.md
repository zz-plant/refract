# Choose a history range and output

Give a command a page title, such as `Bitcoin`. A URL won't work, because it's read
as a title. Pages come from English Wikipedia unless you say otherwise.

## What gets analyzed?

| Command or option | Revisions it reads |
|-------------------|--------------|
| `analyze --depth brief` with no bounds | Latest 20 revisions; change the count with `--brief-limit` |
| `analyze --depth detailed` or `forensic` with no bounds | Available history, paginated from the beginning |
| `analyze --from ID --to ID` | Revisions between the specified bounds, including the endpoints |
| `analyze --since TIMESTAMP` | Revisions from that timestamp onward |
| `claim --text TEXT` | Latest 50 revisions; change the count with `--limit` |
| `snapshot --at DATE` | The latest revision at or before the end of the date, past a state a later edit reverted; 10 revisions read either side to tell |
| `explore PAGE` | Available history at detailed depth; accepts `--from`, `--to`, `--since`, `--depth`, and `--cache` |
| `review PAGE` or `review --pages-file FILE` | Revisions since the last report you acknowledged; the first run sets a baseline |

If you give `brief` a range, it reads that range instead of the latest 20, and still
leaves out the changed text. Long histories take a while to fetch, so start with two
revisions you know or a small `brief` run.

When `analyze` opens the explorer, it shows the results it already has, with the same
range and coverage, and doesn't fetch them again. You can also run `explore` directly
with the same range.

With `--since`, the results are also saved under `~/.wikihistory/observations`, or your
`--cache-dir`, to compare the next run against. They don't include everything that went
into the run, so keep the revisions yourself if you need to rebuild it later.

`--cache` stores revisions in SQLite under `~/.wikihistory/refract.db` (or `--cache-dir`).
It needs Node.js 22.5+ or Bun, because `@refract-org/persistence` uses `node:sqlite`; Node 20
can run every other command but not `--cache`.

With `--cache`, a fixed range is reused only when both ends and everything between them
are saved. An open range always checks the wiki, and a partly saved range is never
quietly widened or shortened. Pages from a custom `--api` skip the cache, so different
wikis can't get mixed up.

## How much detail do you need?

| Depth | What you get | Good for |
|-------|----------------------|------------|
| `brief` | What kind of change, where, and when; the `before` and `after` text is left out | A quick look at recent changes |
| `detailed` | The text that matched or changed | Reading the wording and references |
| `forensic` | The changed text, plus the full wikitext before and after | Looking at the source markup |

Depth only sets how much text you get. It says nothing about how important a change is.

## Where do results appear?

| Command | Result |
|---------|--------|
| `init` | A made-up example you can read in the terminal; no wiki access |
| `init --json` | Fictional sample events as NDJSON; no wiki access |
| `analyze PAGE` in an interactive terminal, with events | Opens the local browser explorer and keeps its server running |
| `analyze PAGE --json` | One event per stdout line; progress messages go to stderr |
| `analyze PAGE --report` | One observation report JSON object |
| `export PAGE --format ndjson` | One exported event per stdout line; pipe it to a file |
| `explore PAGE` | Browser explorer at `localhost:8899`; Ctrl+C stops the server |
| `snapshot PAGE --at DATE` | Terminal text preview and revision metadata |
| `review PAGE` | A Markdown report, which stays pending until you acknowledge it |
| `review PAGE --format json` | The full saved report plus the filtered view, with coverage as fields |

If you redirect `analyze` to a file without `--json`, you may get a summary meant for
reading. Use `--json` when another program will read the output. `explore --no-open` starts the server
without opening a browser automatically.

## Which command keeps checking a source?

| You want | Command | How it runs | What it keeps |
|----------|---------|-------------|---------------|
| To go through every change since your last review | `review` | You run it; changes stay pending until you acknowledge the report | Fetched and reviewed revisions and saved reports, under `--state-dir` |
| To be told when a page on your list changes | `cron` | One run per schedule; exits 1 on new events and can notify Slack, email, or a webhook | Each page's previous observation, under `--cache-dir` |
| To see one page's new revisions while a terminal stays open | `watch` | Polls the latest five revisions every 60 seconds until stopped | Nothing between runs |
| A live feed of edits on a Wikimedia wiki | `stream` | Stays connected to EventStreams until stopped; prints revision metadata without analysis | Nothing |

`cron` tells you that something is new, but keeps no record of who has looked at it. If
you need that, use `review`.

## What does an empty result mean?

It means the rules found nothing in the revisions that were read. Before you conclude
that nothing changed, check the coverage note, which says how much was actually read:

- `insufficient`: fewer than two revisions, so there was nothing to compare.
- `partial`: some revisions or text were missing.
- `unknown`: it couldn't be confirmed that the revisions follow on from each other.

Coverage lists the range you asked for and the range that was read, the number of
revisions, anything missing or unavailable, and any limits. Text isn't compared
across a known gap. You'll find it in the `coverage` field of `analyze --report`, on
stderr when you use NDJSON, and in the explorer (also at `/api/coverage`).

[Reviews](./review.md) keep track of which revisions were fetched and which you've
reviewed, and an incomplete one can't be acknowledged. If an administrator has hidden a
revision's text, the readable revisions on either side are compared, and the report
notes what was hidden.

“Claim not found” means the text didn't match in the revisions that were read. It may
still have appeared earlier or in different words, so try another phrase or a higher
`--limit`.

## Other MediaWiki instances

Use the target wiki's API endpoint:

```bash
refract analyze "Internal Policy" --api https://wiki.example.org/w/api.php --depth brief --json
```

If the wiki needs you to sign in, add your credentials:

| Method | Setting |
|--------|---------|
| Bearer token | `--api-key TOKEN` |
| Basic auth | `--api-user USER --api-password PASSWORD` |
| Gateway client headers | `REFRACT_OAUTH_CLIENT_ID` and `REFRACT_OAUTH_CLIENT_SECRET` environment variables |
| OAuth 2 client credentials | `REFRACT_WIKI_CLIENT_ID` and `REFRACT_WIKI_CLIENT_SECRET` environment variables; `REFRACT_WIKI_TOKEN_URL` when the token endpoint is not the `rest.php` beside the wiki's `api.php` |

On Wikimedia's wikis, also give a contact for whoever is running Refract: `--user-agent "MyTool/1.0
(https://example.org/mytool; me@example.org)"` or the `REFRACT_USER_AGENT` environment
variable. Wikimedia's [User-Agent policy](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy)
asks for it. Requests there stay at or under 180 a minute, below the 200
[Wikimedia allows](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits).

The gateway option only adds headers to each request and doesn't log in through OAuth,
so set those variables only for a wiki that expects them. Credentials you pass on the
command line can show up in process listings; see
[security considerations](./security.md).

Refract reads any MediaWiki wiki through its API. The live API contract workflow exercises
Wikipedia plus Fandom, Miraheze, Arch Wiki, NixOS Wiki and Wikidata on a schedule. Interactive
sign-in is not supported: there is no browser OAuth flow, cookie login, bot-password form or
2FA prompt. For a wiki that requires those, use an API token, basic auth, gateway headers or
OAuth 2 client credentials as in the table above.

## Signing in to Wikimedia

Wikimedia allows 200 requests a minute if you're not signed in, and 2,000 for a signed-in
established editor ([rate limits](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits)).
Pasting a token into `--api-key` doesn't count as signing in there. For that, you need an
OAuth 2 consumer:

1. Register one at [Special:OAuthConsumerRegistration](https://meta.wikimedia.org/wiki/Special:OAuthConsumerRegistration/propose/oauth2)
   on Meta-Wiki, choosing **Client credentials** as the OAuth 2 flow. Refract only reads pages, so you
   don't need any extra grants.
2. Put the ID and secret you get in the environment:

   ```bash
   export REFRACT_WIKI_CLIENT_ID=...
   export REFRACT_WIKI_CLIENT_SECRET=...
   ```

3. Run Refract as before. It gets a four-hour access token from Meta-Wiki, uses it for
   requests to Wikimedia's wikis, and renews it when needed.

You'll still be held to 180 requests a minute until you raise it. If your account is
allowed more, set the number with `--requests-per-minute 1800` or
`REFRACT_REQUESTS_PER_MINUTE`. A new account gets 200 a minute, the same as signed out.

The secret and token are only used with Wikimedia's wikis, and aren't sent to any other
wiki you run against.

## Versioned text you already own

If you keep a document in Git, or as dated copies in a folder, use `--git` or
`--snapshots` with `analyze`, `export`, `claim` or `field`:

```bash
refract analyze docs/policy.md --git ~/src/handbook --json
refract export guidance --snapshots ~/captures --format ndjson
```

Each commit that changed the file, or each dated copy, counts as a revision. HTML and
Markdown are converted first, so headings become sections. Plain text is read as it is.
PDF, DOCX, Confluence, Notion and Google Docs revision histories are not supported; convert
them to one of these formats or export dated snapshots first. Name each saved copy by its date
(`2026-01-15T10-30-00Z.html`): a file whose name has no date is dated by its
modification time, which a copy does not keep. `--wayback` reads the Internet
Archive's copies of a web page instead. See the
[CLI reference](../apps/docs/src/content/docs/cli.md#other-revision-sources).

From the library, you can pass your own text to the analyzers as `Revision[]`. Each
revision needs an ID, page identity, timestamp, content, edit summary, size, and
minor-edit flag. You can also set `parentId` for the revision it came from, and
`contentAvailable: false` when the text was withheld. If your copies have gaps, you'll
see the changes between the copies you have, and any edits in between are lumped together.

[Library integration](./integrations.md#use-a-single-library-adapter) shows how to set
up the imports, and the [revision type](../packages/evidence-graph/src/schemas/revision.ts)
lists every field.
