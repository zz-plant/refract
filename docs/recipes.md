# Recipes

Short, complete examples for common questions. The offline ones use a made-up page
history, and the Wikipedia ones use real revisions.

## Try the offline walkthrough

With the CLI installed, or through `npx @refract-org/cli`:

```bash
refract init
```

In the fictional Rivergate Library sample, the closing time moves from six to
eight, a reference is removed, and a sentence about free printing disappears and
comes back. The reference URL, dates, and revision IDs are made up too, and nothing
is fetched from a wiki.

![Computed observations from the fictional sample](./examples/onboarding.svg)

Inspect the [source revisions](../packages/cli/src/onboarding-sample.ts),
[captured terminal output](./examples/onboarding.txt), and
[complete events](./examples/sample-events.ndjson).

## Review sources since your last check

Use [the review workflow](./review.md) if you want to keep a list of pages, see
what's new on them, and mark changes as reviewed. You can try all of it
[offline](./review.md#try-the-complete-flow-offline) first.

## Inspect changes to a passage

**“What changed in this passage between two revisions?”**

```bash
refract analyze "Bitcoin" --from 345930425 --to 350653695 --depth detailed --json > passage-events.ndjson
jq -c 'select(.eventType == "sentence_modified") | {timestamp, before, after, fromRevisionId, toRevisionId}' passage-events.ndjson
```

`detailed` includes the matched text. `--json` prints one JSON event per line and
keeps the browser from opening. The range is fixed, so new edits to the article
won't change what you see here.

The [Bitcoin walkthrough](./example-output.md) shows this wording change with links
to both revisions. Sentences are matched by how many words they share, so a match
can still have a different meaning.

For a phrase in a page's recent history:

```bash
refract claim "Bitcoin" --text "decentralized" --limit 50
```

This reads the latest 50 revisions and prints the matching text, how close the match
is, the latest revision, and a status. `absent` means the text isn't in the latest
revision. `unknown` means there's only a partial match, or the latest text isn't
available. The first match is the first within those 50 revisions. Partial matches go
by the words a sentence shares with yours; see
[matching rules](./concepts/claim-state-timelines.md#identity-and-matching).

## Inspect an earlier record

**“What did the page say at this date?”**

```bash
refract snapshot "Bitcoin" --at 2024-01-15
```

This shows the page as it stood at the end of that date, with a preview of up to
2,000 characters. A version that was reverted within 48 hours is skipped in favor of
the one before it. Use `--scope lead` or `--scope section --section <heading>` to see
just that part. To read the whole revision, put its ID in this address:

```text
https://en.wikipedia.org/w/index.php?oldid=REVISION_ID
```

To compare it with another revision, run `analyze` with `--from` and `--to`.

## Build a review feed

**“I want a list of removed references for my own application.”**

This offline workflow requires `jq`:

```bash
refract init --json > sample-events.ndjson
jq -c 'select(.eventType == "citation_removed")' sample-events.ndjson > review-events.ndjson
jq '{timestamp, removedReference: .before, fromRevisionId, toRevisionId}' review-events.ndjson
```

You'll get one event: a reference removed between revisions 2 and 3 of the fictional
sample, with the text of the reference and both revision IDs. Compare your file with
the [captured review event](./examples/review-events.ndjson).

Your application can load `review-events.ndjson` into a review queue. You decide where
each event goes and how much it matters. This recipe only writes a local file, so
nothing is sent anywhere.

For real Wikipedia revisions, export a pinned range and attach source links:

```bash
refract export "Bitcoin" --from 369361755 --to 369393212 --format ndjson > wiki-events.ndjson
jq -c 'select(.eventType == "citation_removed") | {
  eventId, timestamp, removedReference: .before,
  priorRevision: ("https://en.wikipedia.org/w/index.php?oldid=" + (.fromRevisionId | tostring)),
  nextRevision: ("https://en.wikipedia.org/w/index.php?oldid=" + (.toRevisionId | tostring))
}' wiki-events.ndjson > wiki-review-items.ndjson
```

The links above are for English Wikipedia. For another wiki, use its own revision
URLs. The events cover only the range you exported, and they don't show why a
reference was removed or whether it backed up the passage.

## Share or check what you found

**“Someone else needs to read this without running Refract.”**

```bash
refract export "Bitcoin" --from 369361755 --to 369393212 --format html > bitcoin-report.html
```

The result is one standalone page with the same timeline as the explorer and a
JSON download. It needs no server.

**“I want to check that a saved result is internally consistent.”**

```bash
refract export "Bitcoin" --from 369361755 --to 369393212 --proof > bitcoin-proof.json
refract verify bitcoin-proof.json --html bitcoin-receipt.html
```

`verify` works offline and exits 1 when a check fails. A pass means the bundle is
consistent with itself. Unless it is signed, anyone who edits it can recompute
every hash, so compare its Merkle root with one you received separately, re-run
the same Refract version over the same range, or sign it with `--sign-key` and
check it with `verify --public-key`. Use 0.6.1 or later:
`verify` in 0.5.17 and earlier does not rehash the events.
[What `verify` checks](https://zz-plant.github.io/refract/bundle-manifest/#checking-a-bundle)
lists the fields a pass does not cover.

## Compare two wikis

```bash
refract diff "Star Wars" --wiki-a https://en.wikipedia.org/w/api.php --wiki-b https://starwars.fandom.com/api.php
```

This compares the topic on both wikis. The pages are live, so your counts will change
over time. Read the actual differences in text and structure before drawing any
conclusions from the numbers.

Add `--detect-borrowing` to measure how much text each pair of wikis shares. It won't
show which wiki copied which.

## Let an agent request history

Use the CLI package that supplies the MCP executable:

```json
{
  "mcpServers": {
    "refract": {
      "command": "npx",
      "args": ["-y", "@refract-org/cli", "mcp"]
    }
  }
}
```

A useful first request is: “Analyze Bitcoin revisions 345930425 through
350653695 with text included. Show the observed wording changes and source
revision IDs. State the analyzed range.”

The events come from Refract, and the explanation is the agent's own.
[MCP reference](./mcp.md) lists the tools and arguments.

## Reproduce the saved examples

After `bun run build`, these commands regenerate the checked-in artifacts:

```bash
bun scripts/capture-onboarding.ts
bun scripts/capture-wiki-examples.ts
```

Both use local inputs. Add `--check` to compare the saved artifacts with current
output without rewriting them. To fetch the pinned Pluto and Bitcoin revision
pairs again, run `bun scripts/capture-wiki-examples.ts --refresh`; that step
requires network access.

## Next steps

- [History range and output guide](./usage.md)
- [Library adapter and data integrations](./integrations.md)
- [Other MediaWiki instances](./usage.md#other-mediawiki-instances)
- [Identity and verification limits](./concepts/claim-state-timelines.md)
