# Review changes to wiki pages you rely on

**What changed since I last reviewed these pages, and where can I inspect it?**

`refract review` gives you a report of every change since your last review.
Changes stay pending until you've read the report and acknowledged it by its ID,
which marks everything in it as reviewed. Anything edited after that shows up in
the next report.

This works best if you already know which wiki pages your work depends on. The
report covers changes to an article's text, citations, and structure, and you
decide which ones matter. It leaves out talk pages and page moves, so use
`analyze` if you need those.

## Try the complete flow offline

```bash
npm install -g @refract-org/cli

refract review --sample --from 1 --state-dir ./review-state --format json > review.json
jq -r '.pages[] | .entries[] | [.eventType, .before, .after] | @tsv' review.json
refract review --sample --state-dir ./review-state --event-type citation_removed
```

The library in this sample is **fictional**, and so are its dates, IDs, and URLs,
so the revision links aren't clickable. The terminal report shows the changed text.
The JSON report also includes the full text of every revision it compared.

Read the unfiltered report, then acknowledge it:

```bash
review_report_id=$(jq -r '.reportId' review.json)
refract review --state-dir ./review-state --ack "$review_report_id"
refract review --sample --state-dir ./review-state
```

The last command reports `no_changes`. Neither `--sample` nor `--ack` contacts a
wiki. [Read the captured review](./examples/review.md),
[inspect its JSON and input revisions](./examples/review.json), or compare the
[citation-only view](./examples/review-citations.md).

## Start a live watchlist

Make a plain-text file with one page title per line. Blank lines, lines starting
with `#`, and repeated titles are ignored:

```text
# Sources I depend on
Bitcoin
Earth
```

```bash
refract review --pages-file pages.txt --state-dir ./source-review --format json > baseline.json
```

On the first run, every page has the status `baseline_required`. That's your
starting point: the page as it is now, with nothing about its earlier history.
Look over the linked revisions, then accept them as your baseline:

```bash
baseline_report_id=$(jq -r '.reportId' baseline.json)
refract review --state-dir ./source-review --ack "$baseline_report_id"
```

On later runs:

```bash
refract review --pages-file pages.txt --state-dir ./source-review > changes.md
refract review --pages-file pages.txt --state-dir ./source-review --format json > changes.json
```

Read the report, then acknowledge its ID with the same `--state-dir`. You can run
the command as often as you like before that. Pending changes stay in the report,
and nothing is listed twice.

If you already know the last revision you read of a page, use
`review "Bitcoin" --from REVISION_ID` on its first run. That sets where the
comparison starts, and you still acknowledge the report afterward. `--from` can't
replace a baseline you've already acknowledged.

For another MediaWiki wiki, add `--api` and any sign-in options it needs. Each
wiki's pages are tracked separately, even when their revision IDs match.

## Inspect changes with context

Every entry has the page, section, date, type of change, and full text before and
after, with links to both revisions and their diff.

```bash
refract review --pages-file pages.txt --event-type citation_removed,sentence_modified
refract review "Bitcoin" --section "History"
refract review "Bitcoin" --text "proof-of-work"
```

Filters only change what you see, and the report says how many entries are hidden.
**Acknowledging a report covers everything in it**, including the hidden entries,
so read the unfiltered version first. In JSON, the full report is in `pages` and
the filtered entries are in `view.pages`.

To use the report in your own application, read the JSON directly:

```bash
jq -c '.pages[] | .entries[] | select(.eventType == "citation_removed") | {entryId, source, timestamp, before, revisionLinks}' changes.json
```

`eventId` identifies the change itself. `entryId` combines it with the wiki and
page, so use that one to remove duplicates across several wikis. `reportId` is a
hash of the saved report, including its inputs, scope, and analyzer version. It
shows whether your copy of the report has been altered, but it can't vouch for the
wiki's content.

## Understand coverage and recovery

| Report field or status | Meaning |
|------------------------|---------|
| `reviewedRevisionId` | The last revision in the report you last acknowledged |
| `baselineRevisionId` | The revision this comparison starts from |
| `fetchedRevisionId` | The last revision fetched so far |
| `latestRevisionId` | The page's newest revision when this run started |
| `pending` | Everything was compared, and there are changes to review |
| `no_changes` | Nothing to report, or no newer revision. The coverage note says which |
| `incomplete` | Something is missing or unclear: the first or last revision, one in between, some text, the order of the revisions, or the rest of a limited fetch |
| `error` | The page couldn't be fetched. Your earlier progress is kept |

The report lists the range you asked for and the range it got, along with any
missing revisions, unavailable text, and cut-off fetches. Text isn't compared
across a known gap. An incomplete report cannot be acknowledged.

If an administrator has hidden an edit's text, you can still finish the review.
The report has a [`revision_hidden`](./events.md#hidden-revisions) entry with the
date and reason, where the wiki's public log gives them. The readable revisions on
either side are compared with each other, so an entry's diff link can run from the
revision before the hidden one to the revision after. If the starting revision is
the hidden one, the coverage note says that changes between it and the next readable
revision can't be shown. If the hidden edit is the latest one read, the page stays
`incomplete` until a readable edit follows it.

Each run fetches up to 200 new revisions per page. If there are more, run the
command again to carry on from where it stopped, or raise `--limit`. A higher
limit won't fill gaps left by revisions that are missing or withheld. For those,
you may need to get access to the source back.

A complete report stays available even if a later fetch fails. `--ack` works from
the saved report without fetching anything, and marks pages as reviewed only up to
where that report ends. Acknowledging the same report twice does no harm, and an
old report can't replace a newer baseline. If one page on your watchlist is
incomplete, the whole report can't be acknowledged. Sort out that page and run it
again, or review the complete pages separately.

The exit status is `0` for a complete report or acknowledgment, `2` for an
incomplete or failed page, and `1` for invalid options or state errors. Having
changes to review doesn't make it nonzero.

Your progress is saved in `~/.refract/review` unless you choose another directory
with `--state-dir`. It holds a progress file and the saved reports with their
source text. Use a separate directory for each review you run independently. A lock
keeps two runs from writing at once. If a run is interrupted, first make sure no
other review is running, then remove the `.lock` directory named in the message and
run it again. Your saved progress is still there.

## See if it works for you

Before you rely on this, try it with a few pages you already check regularly:

1. Write down what you need to catch, and how you check for it now.
2. Read an unfiltered report. Can you follow a change that matters from its text and
   links, without piecing together the page history yourself?
3. Acknowledge it, come back after more edits, and check that the next report starts
   where you left off.
4. Note how long it took, what you caught, what was noise, what was missing, and any
   code you had to write.

That should tell you whether it saves you anything, and which filters are worth
setting up.

To regenerate the captured sample, run `bun scripts/capture-review.ts`. Add
`--check` to compare it without rewriting any files.
