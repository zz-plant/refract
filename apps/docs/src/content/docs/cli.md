---
title: "CLI command reference"
description: "All commands work with wikihistory as a backward-compatible alias (e.g., wikihistory analyze)."
---

All commands work with `wikihistory` as a backward-compatible alias (e.g., `wikihistory analyze`).

The tables describe CLI 0.16.1. To keep checking a source, see
[which command to use](../../../../../docs/usage.md#which-command-keeps-checking-a-source).

## `refract init`

Onboarding — shows what Refract reports on a bundled fictional history, offline.

```bash
refract init
```

`init` uses a bundled fictional library history without fetching a source;
`--json` prints its computed events as NDJSON.

Reference page: [refract init](cli/init.md).

## `refract analyze`

Analyze full edit history of a page.

```bash
refract analyze [page] [options]
```

| Flag | Default | Description |
|---|---|---|
| `page` | required (positional) | Page title |
| `-d, --depth <d>` | `detailed` | Analysis depth: `brief`, `detailed`, `forensic`. See [depth levels](depth.md). |
| `--from <revId>` | — | Start revision ID |
| `--to <revId>` | — | End revision ID |
| `--since <ts>` | — | Analyze revisions from this ISO timestamp. The first revision in the window is not diffed against the one before it. |
| `-j, --json` | off | Print events as JSON, one per line (NDJSON), instead of the interactive view |
| `--brief-limit <n>` | `20` | Revisions read at `brief` depth: the latest N |
| `-c, --cache` | off | Cache revisions in SQLite (`~/.wikihistory/refract.db`). Needs Node.js 22.5+ or Bun and the published `@refract-org/persistence` optional dependency. |
| `--pages-file <path>` | — | Batch file of page titles (one per line). Prints a total, not the events. A failed page is reported and skipped; the command exits 2 if any failed. |
| `--batch-concurrency <n>` | `3` | Pages analyzed at once with `--pages-file` |
| `--api <url>` | `en.wikipedia.org` | MediaWiki API base URL |
| `--cache-dir <path>` | `~/.wikihistory` | Cache directory path |
| `-r, --report` | off | Output `ObservationReport` instead of raw events |
| `--dump <path>` | — | Read revisions from a MediaWiki XML export or dump instead of the API; `-` reads standard input. See [other revision sources](#other-revision-sources) |
| `--wayback` | off | Read the page's Internet Archive snapshots instead of the API. See [other revision sources](#other-revision-sources) |
| `--git <repo>` | — | Read the history of a file in a Git repository instead of the API; the page argument is the file's path. See [other revision sources](#other-revision-sources) |
| `--snapshots <dir>` | — | Read dated copies of a document from a directory instead of the API; the page argument names a subdirectory. See [other revision sources](#other-revision-sources) |

Also accepts the [analyzer options](#analyzer-options).

### Other revision sources

`analyze`, `export`, `claim` and `field` read a page's revisions from the
wiki's API unless told otherwise.

- `--dump <path>` reads a MediaWiki XML export: a file saved from
  `Special:Export` with full history, or a database dump. A `.gz` or `.bz2`
  file is decompressed as it is read, `.bz2` by the system's `bzip2`. `-` reads
  an uncompressed dump from standard input, which is how any other format gets
  in: `7z x -so pages-meta-history1.xml-p1p857.7z | refract analyze "Anarchism" --dump -`.
  The title is matched with underscores as spaces. Revision IDs, parent links,
  editors and edit summaries are the wiki's, and a revision whose text was
  deleted is skipped rather than read as a blank page. Nothing is fetched: the
  page's moves, protection log and talk page are not read, so their events do
  not appear. A dated file gives the same output on every run, however the
  live wiki has changed since. A plain file up to 256 MB is read into memory
  whole, so with `--pages-file` it is read once for every page in it. A larger
  file, a compressed one or standard input is read as a stream: one pass for
  each page, holding one revision at a time and stopping at the end of the
  page, so a dump of any size fits. Standard input serves one page. A
  full-history dump is split into files by page ID; the page is in the file
  whose range holds its ID.
- `--wayback` reads the Internet Archive's snapshots of the page: the page
  argument as a URL, or the article's URL on the `--api` wiki. A snapshot's
  ID is its 14-digit timestamp (`20240101120000`), so `--from` and `--to` take
  those. Snapshots are rendered pages reduced to text, not wikitext: sentence
  events and `claim` work, while citation, template and `field` results do
  not. A page deleted from the wiki can still be read this way. A failed
  request to the archive is an error, not an empty history.
- `--git <repo>` reads a file's history in a Git repository: the page
  argument is the file's path from the top of the repository. Each commit
  that changed the file is a revision, numbered 1, 2, ... oldest first, dated
  by its author date, with the commit's subject as its summary. The commit's
  author is not read. A file the commit deleted is skipped.
- `--snapshots <dir>` reads dated copies of a document from a directory: the
  page argument names a subdirectory of `<dir>` holding the copies, or else
  `<dir>` itself holds them. Each file is a revision, numbered in file-name
  order and dated by the date in its name (`2026-01-15`,
  `2026-01-15T10:30:00Z`, or `2026-01-15T10-30-00Z` where `:` cannot be used;
  UTC when no zone is given). A file whose name has no date is dated by its
  modification time, which a copy or a checkout does not keep, so name each
  file by its date for the same output on every machine. A `.gz` file is
  decompressed.

With `--git` and `--snapshots`, each file is read by the format its name
gives. HTML (`.html`, `.htm`) and Markdown (`.md`) are put in the form the
analyzers read: headings become sections, list items list items, and markup,
scripts, styles and navigation are dropped, so sentence and section events
quote the text a reader sees. Link text is kept and link targets are not.
Plain text (`.txt`) is read as it is, and any other file as wikitext. The same
files give the same events on every run. As with `--dump`, nothing is fetched,
and citation, template and `field` results apply only to wikitext.

```bash
refract export "Example" --dump Example-history.xml --format ndjson
refract claim "Example" --wayback --text "the disputed sentence" --limit 20
refract analyze docs/policy.md --git ~/src/handbook --json
refract export guidance --snapshots ~/captures --format ndjson
```

Reference page: [refract analyze](cli/analyze.md).

## `refract review`

Inspect source changes since the last acknowledged review. Fetched and
acknowledged revisions are kept separately. [Review changes to wiki pages you rely on](../../../../../docs/review.md) covers the
workflow, saved-report format, and coverage requirements.

```bash
refract review [page] [options]
```

| Flag | Default | Description |
|---|---|---|
| `page` | optional (positional) | Page title; can be combined with `--pages-file` |
| `--sample` | off | Review the bundled fictional history offline |
| `--pages-file <path>` | — | Watchlist: one page title per line |
| `--state-dir <path>` | `~/.refract/review` | Review state and saved reports |
| `--from <id>` | — | Initial comparison baseline; does not mark it reviewed |
| `--limit <n>` | `200` | New revisions per page per run; repeat the command to resume |
| `--ack <report-id>` | — | Acknowledge an inspected saved report without fetching |
| `--format <format>` | `markdown` | `markdown` or `json` |
| `--event-type <types>` | — | Show only these comma-separated event types |
| `--section <name>` | — | Show only events in this section |
| `--text <text>` | — | Show only events containing this text |
| `--api <url>` | `en.wikipedia.org` | MediaWiki API base URL |

Exits 2 when a page's status is `error` or `incomplete`.

Reference page: [refract review](cli/review.md).

## `refract claim`

Track a specific claim across revisions.

```bash
refract claim <page> [options]
refract claim --pages-file <path> --text <text> [options]
```

| Flag | Default | Description |
|---|---|---|
| `page` | required unless `--pages-file` | Page title |
| `-t, --text <text>` | required | Claim text to track |
| `--limit <n>` | `50` | Revisions read: the latest N. With both `--from` and `--to`, the whole range unless set |
| `--from <revId>` | — | Start revision ID; reads forward from it |
| `--to <revId>` | — | End revision ID; without `--from`, reads backward from it |
| `--pages-file <path>` | — | Track the passage on each page in this file, one title per line; `#` starts a comment. Not with `--from` or `--to` |
| `--batch-concurrency <n>` | `3` | Pages read at once with `--pages-file` |
| `--dump <path>` | — | Read revisions from a MediaWiki XML export or dump instead of the API; `-` reads standard input. See [other revision sources](#other-revision-sources) |
| `--wayback` | off | Read the page's Internet Archive snapshots instead of the API. See [other revision sources](#other-revision-sources) |
| `--git <repo>` | — | Read the history of a file in a Git repository instead of the API; the page argument is the file's path. See [other revision sources](#other-revision-sources) |
| `--snapshots <dir>` | — | Read dated copies of a document from a directory instead of the API; the page argument names a subdirectory. See [other revision sources](#other-revision-sources) |
| `--sample <n>` | — | Read N revisions spread across the history (or the `--from`/`--to` range) instead of consecutive ones, leaving out states a later edit reverted. Not with `--limit` |
| `--locate` | off | Narrow each transition between revisions that are not adjacent to the edit that made it. Not with `--pages-file`, `--dump` or `--wayback` |
| `-j, --json` | off | Print the result as one JSON document instead of text |
| `-c, --cache` | off | Cache revisions in SQLite |
| `--api <url>` | `en.wikipedia.org` | MediaWiki API base URL |

`--json` prints one indented JSON object and nothing else on stdout: `statement`,
`page`, `pageId`, `claimId`, `status`, `latestRevisionId`, `latestMatch`,
`historySummary`, `caveats`, `revisions`, where each entry has `revisionId`,
`timestamp`, `text`, `section` and `match` (`exact` or `partial`), and
`transitions`, one per change in the passage's presence or wording (see
[transitions](./temporal-model.md#claim-trajectories)). `claimId` is the ID the text output
prints. The text output lists the same transitions, one per line.

```bash
refract claim "Pluto" --text "ninth and smallest" --from 71593043 --to 71601937 --json | jq '.status, .revisions[0].revisionId'
```

With `--pages-file`, pages are reported in the file's order. `--json` prints one
line per page: the same object, or `{"page", "status": "error", "error"}` for a
page that could not be read; text output is one line per page. The command exits
2 when any page failed. Searching a set of pages finds a passage that moved
between them, as when one article is merged into another.

Consecutive revisions place every change exactly, but 50 of them cover days on a
busy page. `--sample` covers the whole history, and each change then lies
between two samples. `--locate` finds the edit inside that bracket: it reads the
revisions between, drops the states a later edit in the bracket reverted, and
searches them eight at a time for the first that holds the new state (the
passage present, absent, or in the new wording). Each such transition gains
`located` (`revisionId`, `timestamp`, `previousRevisionId`, `requests`), and its
text line ends `made by rev N (…), after rev M`. The search assumes the
passage changed once in the bracket; see
[claim trajectories](./temporal-model.md#claim-trajectories).

```bash
refract claim "Pluto" --text "dwarf planet in the Kuiper belt" --sample 120 --locate
```

Reference page: [refract claim](cli/claim.md).

## `refract field`

Track a template parameter, such as an infobox field, across revisions.

```bash
refract field <page> --param <name> [options]
refract field --pages-file <path> --param <name> [options]
```

| Flag | Default | Description |
|---|---|---|
| `page` | required unless `--pages-file` | Page title |
| `-p, --param <name>` | required | Parameter to track, e.g. `result` |
| `--template <name>` | any | Read the parameter only from this template, e.g. `Infobox military conflict`. A page that calls the template's module directly, as `{{#invoke:Infobox military conflict\|main …}}`, matches the same name. Without it, the first top-level template in page order that has the parameter is read, and a note names any others. |
| `--limit <n>` | `50` | Revisions read: the latest N. With both `--from` and `--to`, the whole range unless set |
| `--from <revId>` | — | Start revision ID; reads forward from it |
| `--to <revId>` | — | End revision ID; without `--from`, reads backward from it |
| `--pages-file <path>` | — | Track the field on each page in this file, one title per line. Not with `--from` or `--to` |
| `--batch-concurrency <n>` | `3` | Pages read at once with `--pages-file` |
| `--dump <path>` | — | Read revisions from a MediaWiki XML export or dump instead of the API; `-` reads standard input. See [other revision sources](#other-revision-sources) |
| `--wayback` | off | Read the page's Internet Archive snapshots instead of the API. See [other revision sources](#other-revision-sources) |
| `--git <repo>` | — | Read the history of a file in a Git repository instead of the API; the page argument is the file's path. See [other revision sources](#other-revision-sources) |
| `--snapshots <dir>` | — | Read dated copies of a document from a directory instead of the API; the page argument names a subdirectory. See [other revision sources](#other-revision-sources) |
| `-j, --json` | off | Print the result as one JSON document instead of text; with `--pages-file`, one line per page as `claim` does |
| `--api <url>` | `en.wikipedia.org` | MediaWiki API base URL |

Each entry in `changes` is a revision whose value differed from the one before
it. Its `kind` is `added` or `removed` when the field appears or goes, `text`
when its prose changes, and `markup` when only its wikitext does: a reference
removed while the words stay is a `markup` change. `returnsToEarlierText` marks
a value that matches one seen earlier in the selection, and `returns` counts
them, which is how back-and-forth over a field shows. `value` is the
parameter's wikitext; `text` is it with references, comments and link markup
removed, list templates such as `{{blist}}` and `{{plainlist}}` reduced to
their items, and other templates removed, so an item added to a listed value is
a `text` change. Names of templates and parameters compare without regard to
case. Refract records what the field said, not whether it was right.

Each change also names the revision before it, as `refract claim`'s transitions
do: `previousRevisionId` and `previousTimestamp` are the fetched revision with
readable text that came before it, and `adjacent` is true when that revision is
its parent. A change happened after `previousRevisionId` and at or before
`revisionId`; when `adjacent` is false, revisions that were not fetched lie
between them. The first revision read has no `previousRevisionId`, so a value
reported `added` there may be older than the range.

```bash
refract field "Pluto" --param discoverer --template "Infobox planet" --json | jq '.changes[] | [.revisionId, .kind, .text]'
```

Reference page: [refract field](cli/field.md).

## `refract linksearch`

List the pages that link to a domain, as Special:LinkSearch does, one title per
line so the output can be a `--pages-file`.

```bash
refract linksearch <domain> [options]
```

| Flag | Default | Description |
|---|---|---|
| `domain` | required (positional) | A host with an optional path, e.g. `example.org` or `example.org/news`. A protocol is dropped; a leading `*.` also matches subdomains. Both http and https links match |
| `--subdomains` | off | Also match subdomains, by querying `*.<domain>` as well |
| `--namespace <n>` | `0` | Namespace to search; `0` is articles |
| `--limit <n>` | `10000` | Links read per query. A note says when a query stopped there |
| `-j, --json` | off | Print `queries`, `namespace`, `pages` (each with `title`, `pageId` and its matching `urls`), `links`, `truncated` and `caveats` |
| `--api <url>` | `en.wikipedia.org` | MediaWiki API base URL |

Titles go to stdout sorted, and the count and notes to stderr. The wiki
reports the links pages have now: a link removed before the search is not
found, so a page that dropped a source has to be named some other way. Any
link on the page counts, not only one inside a reference. The domain is
yours to choose; Refract keeps no list of sources to look for.

```bash
refract linksearch example.org --subdomains > pages.txt
refract export --pages-file pages.txt --format ndjson > events.ndjson
```

Reference page: [refract linksearch](cli/linksearch.md).

## `refract snapshot`

Reconstruct page state at a point in time.

```bash
refract snapshot <page> [options]
```

| Flag | Default | Description |
|---|---|---|
| `page` | required (positional) | Page title |
| `--at <date>` | today | Target date (ISO 8601, e.g. `2024-01-15`), read to its end in UTC, or a timestamp (`2024-01-15T12:00:00Z`). Finds the latest revision at or before it. |
| `--scope <scope>` | `full` | Text to show: `lead`, `section` (with `--section`) or `full` |
| `--section <heading>` | — | The section to show with `--scope section`, by its heading in the revision found, so a heading renamed since is found under its name then |
| `--keep-reverted` | off | Show the revision live at the date even when a later edit reverted it |
| `--revision-limit <n>` | `10` | Revisions read on each side of the date to find reverted states |
| `-c, --cache` | off | Cache revisions in SQLite |
| `--api <url>` | `en.wikipedia.org` | MediaWiki API base URL |

Displays section list, plain text of the scope, and metadata (revision ID, editor, size,
edit comment). Text is truncated at 2000 characters.

When the revision live at the date is a state a later edit undid within 48
hours, as vandalism reverted the next morning is, the snapshot steps back to
the latest revision before it that was not, and prints `Skipped rev N`.
Reverted states are found among the revisions read around the date by
`findRevertedStates`: a later revision with the same `sha1` as an earlier one,
or a size change of 30% or more that a later revision repairs to within 1%.

Reference page: [refract snapshot](cli/snapshot.md).

## `refract drift`

Observe constitutional-drift signals over a page's revision history.

```bash
refract drift <page> [options]
```

| Flag | Default | Description |
|---|---|---|
| `page` | required (positional) | Page title |
| `--from-revision <revId>` | — | Start revision ID |
| `--to-revision <revId>` | — | End revision ID |
| `--revision-limit <n>` | `500` | Max revisions to fetch |
| `-f, --format <format>` | `ndjson` | Output format: `ndjson`, `json`, or `markdown` |

Emits one `constitutional_drift_window` record with bot share, protected-edit
share, procedural depth, rule-migration count, and revert asymmetry. Signals
whose metadata is absent are reported as `null` rather than fabricated. The
window is descriptive; it does not score the institution.

Reference page: [refract drift](cli/drift.md).

## `refract cron`

One-shot re-observation for cron scheduling.

```bash
refract cron <pages-file> [options]
```

| Flag | Default | Description |
|---|---|---|
| `pages-file` | required (positional) | Batch file of page titles (one per line) |
| `-i, --interval <hrs>` | from last observation | Lookback window in hours |
| `--notify-slack` | off | Send Slack notification on changes |
| `--notify-email` | off | Send email notification on changes |
| `--notify-webhook <u>` | — | Send generic webhook POST on changes |
| `--cache-dir <path>` | `~/.wikihistory` | Where each page's previous observation is kept; persist it between runs |
| `--api <url>` | `en.wikipedia.org` | MediaWiki API base URL |

Prints a per-page report and `Total new events: N`, and exits 1 when N > 0 — or on any
error. See [scheduled monitoring](cron.md) for the comparison, state and scheduling.

Reference page: [refract cron](cli/cron.md).

## `refract diff`

Cross-wiki comparison (2+ wikis).

```bash
refract diff <topic> [options]
```

| Flag | Default | Description |
|---|---|---|
| `topic` | required (positional) | Page title to compare across wikis |
| `--wiki-a <url>` | required | First wiki API URL |
| `--wiki-b <url>` | required | Second wiki API URL |
| `--wiki-c <url>` | optional | Third wiki API URL |
| `--wiki-d <url>` | optional | Fourth wiki API URL |
| `--wiki-e <url>` | optional | Fifth wiki API URL |
| `--wiki-f <url>` | optional | Sixth wiki API URL |
| `-d, --depth <d>` | `detailed` | Analysis depth. See [depth levels](depth.md) |
| `--detect-borrowing` | off | Measure the text each pair of wikis shares. See the [cross-wiki tutorial](tutorials/cross-wiki-diff.md#4-measure-shared-text). |
| `--title <label=title>` | the topic | The page's title on one wiki, by its `--wiki-` label, e.g. `--title "b=Каллас, Кая"`. Repeatable |
| `--resolve-titles` | off | Find each other wiki's title through wiki A's interlanguage links, matched by the wiki's host prefix (`ru` in `ru.wikipedia.org`) or its content language. A wiki with no link is an error that names the `--title` to give |

The report lists the domains each wiki's latest revision cites, with counts per
wiki, most cited first. Cited URLs compare across languages where text does
not; `--detect-borrowing` measures shared wording, which is near zero between
two languages.

```bash
refract diff "Kaja Kallas" --wiki-a https://en.wikipedia.org/w/api.php \
  --wiki-b https://ru.wikipedia.org/w/api.php --resolve-titles --depth brief
```

Reference page: [refract diff](cli/diff.md).

## `refract eval`

Run the evaluation harness.

```bash
refract eval [options]
```

| Flag | Default | Description |
|---|---|---|
| `--page <title>` | — | Run only for a specific page |
| `--ground-truth <path\|builtin>` | — | Validate against ground truth labels |

Reference page: [refract eval](cli/eval.md).

## `refract classify`

Classify a single observation boundary using an inference provider.

```bash
refract classify <boundary> --input '<json>'
```

| Boundary | What it decides | Default | Model question |
|----------|----------------|---------|----------------|
| `revert` | Is this edit comment a revert? | 6 regex patterns | "Does this comment indicate a revert?" |
| `sentence_similarity` | Are these two sentences the same claim? | Word-overlap ratio (0.8) | "Are these the same claim?" |
| `heuristic` | What kind of edit is this? | Size thresholds + comment patterns | "Classify this edit by type" |
| `template_signal` | What policy signal does this template represent? | Name-to-type lookup | "What signal does this template represent?" |
| `activity_spike` | Is this day's talk activity meaningful? | 3x moving average | "Is this a meaningful spike?" |

| Flag | Default | Description |
|------|---------|-------------|
| `--input <json>` | — | Input data as JSON string |
| `--api-key <key>` | env `REFRACT_INFERENCE_API_KEY` | API key for inference provider |
| `--endpoint <url>` | env `REFRACT_INFERENCE_ENDPOINT` | OpenAI-compatible endpoint (OpenAI, DeepSeek, Ollama, etc.) |
| `--model <name>` | `gpt-4o-mini` | Model name |

Each boundary's default is the mechanical heuristic. Pass an API key or set `REFRACT_INFERENCE_API_KEY` to call a model instead. Works with any OpenAI-compatible provider — DeepSeek, Ollama, Anthropic, Together, Anyscale, or local servers.

```bash
# OpenAI
refract classify revert --input '{"comment":"reverted vandalism"}'

# DeepSeek
refract classify revert --input '{"comment":"..."}' \
  --endpoint https://api.deepseek.com/v1/chat/completions \
  --model deepseek-chat

# Local Ollama
refract classify revert --input '{"comment":"..."}' \
  --endpoint http://localhost:11434/v1/chat/completions \
  --model llama3
```

The output includes `source: "model"` or `"default"` for auditability.

Reference page: [refract classify](cli/classify.md).

## `refract export`

Export analysis as structured data.

```bash
refract export <page> [options]
```

| Flag | Default | Description |
|---|---|---|
| `page` | required unless `--pages-file` | Page title |
| `-f, --format <fmt>` | `json` | Output format: `json`, `csv`, `ndjson`, `html`, `parquet`, `sqlite` (`sqlite` needs Node.js 22.5+ or Bun and writes an `events` table with FTS5) |
| `--bundle` | off | Export as evidence bundle with a SHA-256 hash of its contents (not signed). See [bundle format](bundle-manifest.md). |
| `--manifest` | off | Export as replay manifest with all hashes. See [manifest format](bundle-manifest.md). |
| `--proof` | off | Export as self-contained verification bundle with Merkle inclusion proofs. |
| `--sign-key <path>` | — | Sign the `--proof` bundle's manifest hash with this Ed25519 private key (PEM), as from `openssl genpkey -algorithm ed25519`. See [signed bundles](bundle-manifest.md#signed-bundles) |
| `--from <revId>` | — | Start revision ID |
| `--to <revId>` | — | End revision ID |
| `--since <ts>` | — | Analyze revisions from this ISO timestamp |
| `--flatten` | off | Flatten nested fields into columns (`csv`) |
| `--pages-file <path>` | — | Export each page in this file, one title per line, as NDJSON. Needs `--format ndjson`; not with `--from`, `--to`, `--bundle`, `--manifest` or `--proof` |
| `--batch-concurrency <n>` | `3` | Pages analyzed at once with `--pages-file` |
| `--dump <path>` | — | Read revisions from a MediaWiki XML export or dump instead of the API; `-` reads standard input. See [other revision sources](#other-revision-sources) |
| `--wayback` | off | Read the page's Internet Archive snapshots instead of the API. See [other revision sources](#other-revision-sources) |
| `--git <repo>` | — | Read the history of a file in a Git repository instead of the API; the page argument is the file's path. See [other revision sources](#other-revision-sources) |
| `--snapshots <dir>` | — | Read dated copies of a document from a directory instead of the API; the page argument names a subdirectory. See [other revision sources](#other-revision-sources) |
| `--api <url>` | `en.wikipedia.org` | MediaWiki API base URL |

Also accepts the [analyzer options](#analyzer-options).

`export` analyzes at `detailed` depth: the page's full history, or the range that `--from`, `--to` or `--since` selects. With no events it
writes nothing to stdout (the notice goes to stderr), so an empty NDJSON file stays
empty.

With `--pages-file`, each line is one event with `pageTitle` and `pageId` added,
pages in the file's order, and each event keeps the `eventId` a single-page
export gives it. Progress and a total go to stderr. A page that cannot be read
is reported on stderr and skipped, and the command exits 2.

```bash
refract export --pages-file pages.txt --format ndjson --since 2026-06-01 > events.ndjson
```

Every format except `--manifest`, which holds hashes and no text, credits the page: title, links
to the page and its history, and the license when it is known. JSON and NDJSON carry it as
[`attribution`](schema.md#credit-attribution), CSV and Parquet as four last columns
(`pageTitle`, `sourceUrl`, `license`, `licenseUrl` in plain CSV; `page_title`, `source_url`,
`license`, `license_url` in Parquet and `--flatten`), and HTML as a line at the foot. Keep it with any text you
republish.

Reference page: [refract export](cli/export.md).

## `refract verify`

Check a verification bundle's events, manifest hash, Merkle root and inclusion proofs, and its signature if it has one, and optionally write the result as an HTML file. It rehashes each event and checks each proof against the manifest's root, which 0.5.17 and earlier did not. See [what it checks](bundle-manifest.md#checking-a-bundle) and [signed bundles](bundle-manifest.md#signed-bundles).

```bash
refract verify <bundle.json> [options]
```

| Flag | Default | Description |
|---|---|---|
| `bundlePath` | required (positional) | Path to verification bundle JSON file |
| `--html <outPath>` | — | Also write the result as an HTML file |
| `--public-key <path>` | — | Require a signature made with this Ed25519 public key (PEM). Fails a bundle that is unsigned, signed with another key, or changed after signing. Without it, a signature is checked against the key the bundle carries |

```bash
refract verify earth-proof.json
refract verify earth-proof.json --html receipt.html
```

Reference page: [refract verify](cli/verify.md).

## `refract delegation`

Write [STD-07](https://ethotechnics.org/standards/std-07-revisable-delegation-record)
discrepancy records for another system to read. Refract does not decide which change
matters: the operator states it, and none of the three required options has a default.

```bash
refract delegation <page> --subject <id> --expected <clause> --when <rule> [options]
```

| Flag | Default | Description |
|---|---|---|
| `page` | required (positional) | Page title |
| `--subject <id>` | required | What the receiving system calls the thing this is about |
| `--expected <clause>` | required | The assumption these changes would violate |
| `--when <rule>` | required | Which events count: `weakening`, `strengthening`, `direction-changed`, `citation-removed`, `any` |
| `-s, --section <name>` | — | Only events in this section |
| `-o, --out <file>` | stdout | Write the records to a file |

Exits 2 on missing or invalid input.

Reference page: [refract delegation](cli/delegation.md).

## `refract explore`

Start a local web explorer with timeline, evidence table, and diff viewer.

![refract explore web UI](explore-ui.svg)

```bash
refract explore <page> [options]
```

| Flag | Default | Description |
|---|---|---|
| `page` | required (positional) | Page title |
| `-p, --port <n>` | `8899` | Server port |
| `--no-open` | off | Don't open browser automatically |
| `--from <revId>` | — | Start revision ID |
| `--to <revId>` | — | End revision ID |
| `--since <ts>` | — | Start timestamp |
| `--depth <d>` | `detailed` | Analysis depth: `brief`, `detailed`, `forensic` |
| `-c, --cache` | off | Reuse a continuous fixed range from the local cache. Needs Node.js 22.5+ or Bun. |
| `--api <url>` | `en.wikipedia.org` | MediaWiki API base URL |

Also accepts the [analyzer options](#analyzer-options).

Reference page: [refract explore](cli/explore.md).

## `refract visualize`

Export evidence graph as a diagram.

```bash
refract visualize <page> [options]
```

| Flag | Default | Description |
|---|---|---|
| `page` | required (positional) | Page title |
| `-f, --format <fmt>` | `mermaid` | Output format: `mermaid`, `dot` |
| `--all` | off | Show all event types (default: claim events only) |
| `--api <url>` | `en.wikipedia.org` | MediaWiki API base URL |

Reference page: [refract visualize](cli/visualize.md).

## `refract watch`

Live polling daemon for new edits.

```bash
refract watch <page> [options]
```

| Flag | Default | Description |
|---|---|---|
| `page` | required (positional) | Page title |
| `-s, --section <name>` | — | Watch a specific section only |
| `-i, --interval <ms>` | `60000` | Poll interval in milliseconds |
| `--api <url>` | `en.wikipedia.org` | MediaWiki API base URL |

Reference page: [refract watch](cli/watch.md).

## `refract mcp`

Start MCP server for AI agent integration.

```bash
refract mcp
```

Reference page: [refract mcp](cli/mcp.md).

| Flag | Default | Description |
|---|---|---|
| `--http <port>` | — | Serve Streamable HTTP on this port instead of stdio |
| `--host <host>` | — | Host to bind for --http (default 127.0.0.1) |

## `refract stream`

Live stream of Wikipedia edits via EventStreams. Connects to Wikimedia's real-time
edit feed and prints events as they happen.

```bash
refract stream [page] [options]
```

| Flag | Default | Description |
|---|---|---|
| `page` | optional | Page title to watch. Omit to stream all edits. |
| `--wiki <wiki>` | `enwiki` | Wiki to stream (e.g., `enwiki`, `dewiki`, `frwiki`) |

Filters out bot edits and non-main-namespace changes automatically. Press Ctrl+C
to stop.

```bash
# Watch all edits on English Wikipedia
refract stream

# Watch a specific page
refract stream "COVID-19"

# Watch German Wikipedia
refract stream "COVID-19" --wiki dewiki
```

The stream provides revision metadata (ID, user, comment, timestamp) but not full
revision content. Use `refract analyze` for full content analysis.

Reference page: [refract stream](cli/stream.md).

## Global options

These options apply to most commands:

| Flag | Description |
|---|---|
| `--api <url>` | MediaWiki API base URL (default: `en.wikipedia.org`) |
| `--cache-dir <path>` | Cache directory path (default: `~/.wikihistory`) |
| `--api-key <token>` | API key for bearer token auth |
| `--api-user <user>` | Username for basic auth |
| `--api-password <pass>` | Password for basic auth |
| `--user-agent <string>` | Who is running Refract, on every command: a name and a contact, such as `MyTool/1.0 (https://example.org/mytool; me@example.org)`. Also read from `REFRACT_USER_AGENT`; the flag wins |
| `--requests-per-minute <n>` | Requests a minute to Wikimedia's wikis, on every command (default 180). Also read from `REFRACT_REQUESTS_PER_MINUTE`; the flag wins |
| `--maxlag <seconds>` | Pause while the wiki's databases are more than this many seconds behind, on every command (default 5; `off` to never pause). Also read from `REFRACT_MAXLAG`; the flag wins. See [Rate limits](faq.md#rate-limits) |
| `--progress <format>` | Print each step on stderr as it happens, on every command: `text` or `ndjson`. Also read from `REFRACT_PROGRESS`. See [Watching a run](#watching-a-run) |
| `--progress-file <path>` | Append each step to this file as NDJSON. Also read from `REFRACT_PROGRESS_FILE` |
| `--receipt <path>` | Write a run receipt to this file, or one file per run into this directory. Also read from `REFRACT_RECEIPT` |
| `--no-account-classes` | Skip the list=users lookup that adds account classes and ages to events (or REFRACT_ACCOUNT_CLASSES=off) |

Wikimedia's [User-Agent policy](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy)
asks whoever runs a client to name it and give a URL or an email. Refract sends what you
give, then its own name and version: `MyTool/1.0 (https://example.org/mytool; me@example.org) Refract/0.11.0`.
Without `--user-agent` or `REFRACT_USER_AGENT` (0.11.0+) it sends Refract's own name and contact, as
every other unnamed copy does. Printable ASCII only.

To sign in to a wiki with an OAuth 2 consumer, set `REFRACT_WIKI_CLIENT_ID` and
`REFRACT_WIKI_CLIENT_SECRET` (0.11.0+). Refract trades them for a short-lived access
token and renews it. [Signing in to Wikimedia](../../../../../docs/usage.md#signing-in-to-wikimedia)
covers registering the consumer and raising the rate.

Client-credential headers (`X-OAuth-Client-Id`, `X-OAuth-Client-Secret`) come from the
`REFRACT_OAUTH_CLIENT_ID` and `REFRACT_OAUTH_CLIENT_SECRET` environment variables
(0.5.17+). Up to 0.5.7 they were read from `OAUTH_CLIENT_ID` and
`OAUTH_CLIENT_SECRET` and sent to whatever wiki was queried, Wikipedia included; do
not set those names for Refract.

## Watching a run

A long reconstruction or a scheduled job can go quiet for many reasons: a rate limit, a
page with a long history, a wiki that keeps refusing requests, or a run that never
started. Three options, on every command, make that visible. All three leave stdout as it
was, so `--json` output is unchanged.

`--progress text` prints a line on stderr for each step as it happens:

```
refract: started cron
refract: Bitcoin: started
refract: Bitcoin: +50 revisions (50 so far, more to fetch)
refract: waited 2.4s to stay within the rate limit (en.wikipedia.org)
refract: Bitcoin: +12 revisions (62 so far, done)
refract: Bitcoin: done (62 revisions, 18 events)
refract: finished cron in 14.2s (exit 0). 1 page, 62 revisions, 3 requests.
```

Retries keep the line they always printed (`refract: retrying request ...`). A request
that went out on time gets no line of its own; it counts toward the totals.

`--progress ndjson` prints the same steps as one JSON object per line, and
`--progress-file <path>` appends them to a file, so they do not mix with other stderr
output. Each line has `type`, `at` (ISO time) and `runId`, which is the same for every
line of one run:

| `type` | Fields | When |
|---|---|---|
| `run_start` | `command` | The command began |
| `run_end` | `command`, `status` (`ok`, `failed`, `interrupted`), `exitCode`, `reason` | The command ended |
| `page_start` | `page` | A page of a batch, `cron` or `review` began |
| `page_done` | `page`, `revisions`, `events` | It finished; the counts where the command knows them |
| `page_error` | `page`, `error` | It failed |
| `request` | `host`, `queuedMs` | A request went to the wiki, after waiting `queuedMs` for a slot under the rate limit |
| `retry` | `host`, `attempt`, `maxAttempts`, `reason`, `waitMs` | A request is being sent again |
| `lag_wait` | `host`, `waitMs` | The wiki's databases were behind (`--maxlag`), and the run is waiting for them |
| `revisions` | `page`, `fetched`, `total`, `more` | A batch of revisions arrived |
| `cache_hit`, `cache_miss` | `page`, `revisions` | `--cache` served the range, or could not |

`--receipt <path>` writes a JSON record of the run. It is written when the run starts,
rewritten as each page finishes, and written a last time when the run stops, whether it
finished, failed, or was stopped by SIGINT or SIGTERM. Given a directory (one that exists,
or a path ending in `/`), it writes one file per run, named by start time, command and
run ID.

```json
{
  "format": "refract-run-receipt/v1",
  "runId": "3f2a9c1e",
  "command": "cron",
  "argv": ["cron", "pages.txt", "--receipt", "receipts/"],
  "startedAt": "2026-12-16T06:00:00.120Z",
  "updatedAt": "2026-12-16T06:00:14.310Z",
  "endedAt": "2026-12-16T06:00:14.310Z",
  "durationMs": 14190,
  "status": "ok",
  "exitCode": 1,
  "stopReason": "completed",
  "outcome": "2 new events",
  "pages": { "started": 3, "done": 3, "failed": 0, "last": "Climate change" },
  "revisionsFetched": 62,
  "api": { "requests": 9, "retries": 1, "retryWaitMs": 5000, "queuedMs": 2400, "longQueues": 1, "cacheHits": 0, "cacheMisses": 0 },
  "errors": []
}
```

| Field | Meaning |
|---|---|
| `status` | `running` while the run goes; then `ok`, `failed` or `interrupted` |
| `stopReason` | `completed`, `nonzero_exit`, `error` (with `message`), or `signal` (with `message`) |
| `outcome` | What an exit code that reports a result meant: `cron` exits 1 when it found new events, and its receipt still says `ok` |
| `pages.last` | The page the run was on most recently |
| `api.queuedMs`, `api.longQueues` | Time requests waited under the rate limit, and how many waited a second or more |
| `errors` | The first 20 errors, with the page each came from |

Credential values in `argv` (`--api-key`, `--api-password`) are written as `***`.

A receipt still marked `running` long after its `updatedAt` is a run that died without
saying so: killed, or the machine went down. No receipt at all, where a schedule expected
one, is a run that never started.

## Analyzer options

`analyze`, `export`, `delegation`, and `explore` accept these overrides:

| Flag | Default | Description |
|---|---|---|
| `--config <path>` | — | JSON object with analyzer config overrides. Keys may be camelCase (`AnalyzerConfig`) or snake_case; explicit flags override the file. |
| `--similarity <n>` | `0.8` | Sentence matching threshold (0–1) |
| `--revert-patterns <path>` | — | File of revert regex patterns, one per line |
| `--cluster-window <min>` | `60` | Window in minutes within which three or more edits become one `edit_cluster_detected` event |
| `--spike-factor <n>` | `3` | A day's talk-page edits become a `talk_activity_spike` at this multiple of the moving average, and never below three edits |
| `--talk-window <days>` | `7/3` | Talk correlation window as "before/after" in days |
| `--section-rename <mode>` | `exact` | A heading that disappears while another appears: `exact` reports one renamed section when the text under it is identical, `similarity` also when its word overlap reaches `--similarity`, `none` reports a removal and an addition |
