# Use observations in your application

You can use Refract from your application through exported files, the library, or an
agent. For a complete example with exported files, see the
[review-feed recipe](./recipes.md#build-a-review-feed).

## Use a single library adapter

Install the packages your adapter needs:

```bash
bun add @refract-org/evidence-graph @refract-org/ingestion @refract-org/analyzers
```

Keep all your Refract imports in one file, so there's only one place to change when
you upgrade:

```typescript
// refract-adapter.ts
import { annotateEvents, buildRevisionEvents } from "@refract-org/analyzers";
import type { EvidenceEvent, Revision } from "@refract-org/evidence-graph";
import { MediaWikiClient } from "@refract-org/ingestion";

export { annotateEvents, buildRevisionEvents, MediaWikiClient };
export type { EvidenceEvent, Revision };
```

Pass in your revisions, and you get back a list of changes:

```typescript
import { annotateEvents, buildRevisionEvents } from "./refract-adapter.js";
import type { Revision } from "./refract-adapter.js";

// Populate this from your versioned source, in chronological order.
export function observationsFor(revisions: Revision[]) {
  return annotateEvents(buildRevisionEvents(revisions, { depth: "detailed" }));
}
```

`buildRevisionEvents` only compares the revisions you pass in and doesn't fetch
anything. `annotateEvents` adds the event schema version and the enrichment fields.
Talk-page and page-log events need extra data that the CLI fetches for itself, so if
you want those from the library, you'll have to supply it.

For complete input objects, see the
[saved Bitcoin revision pairs](./examples/bitcoin-revisions.json), and for a script
you can run, the [capture script](../scripts/capture-wiki-examples.ts). Analyze each
pair on its own. Otherwise the gap between them would show up as an edit that never
happened.

## Query an exported event file

Native NDJSON uses camelCase fields such as `eventType` and `fromRevisionId`.
Flattened CSV uses names such as `event_type` and `from_revision_id`; choose one
format and inspect its fields before writing queries.

For a downloaded copy of the [fictional sample](./examples/sample-events.ndjson),
this Python snippet selects reference removals:

```python
import json

with open("sample-events.ndjson") as source:
    removals = [
        event for line in source if line.strip()
        if (event := json.loads(line))["eventType"] == "citation_removed"
    ]
for event in removals:
    print(event["timestamp"], event["before"])
```

A SQL engine with a JSON reader can query the same file. For DuckDB, use the
native field name:

```sql
SELECT eventType, count(*) AS events
FROM read_json_auto('sample-events.ndjson', format='newline_delimited')
GROUP BY eventType;
```

CSV without `--flatten` truncates the before/after text to 200 characters. Use
NDJSON when your application needs the complete exported text and nested facts.

## Add history to retrieval or a review queue

Keep the current text alongside its captured revision ID. Store observations
with their revision range and extraction settings. When your application finds
a relevant change, link the reader to the input revisions and show the changed
text or removed reference.

Linking claims, deciding what needs review, and any ranking or notifications are up to
your application. A changed sentence or a removed reference isn't enough on its own to
reject a passage.

## Scheduled observation

`refract cron` checks a list of pages once. Run it from your own scheduler as often as
you need, and send the results on to a queue, storage, or review service yourself. You
only see what had changed at each check, so it isn't a continuous feed of every edit.

## Agent tools

With the [MCP setup](./mcp.md), an agent can look up page histories. Ask it to give the
revision range, the text it found, and the revision IDs along with its explanation, so
you can tell what came from the page and what's the agent's own reading.

## Reproduction

If you may need to rebuild a result later, keep the revisions, supporting metadata,
analyzer versions, and configuration. A verification bundle lets you check that its
hashes and proofs are consistent, without fetching the source or rerunning the
analyzers. [Verification scope](../ARCHITECTURE.md#replay-and-verification)
describes what the checks establish.

## Consume saved source reviews

Use `review --pages-file pages.txt --format json` when your application needs to keep
track of what's been reviewed. The report includes the wiki and page, the full changed
text, revision links, coverage, inputs, and analyzer version. Use `entryId` to remove
duplicates. Filters only change the view, and the saved report keeps every entry.

Fetching new revisions leaves them pending. Acknowledging a report by its `reportId`
marks only what's in that report as reviewed, so later edits wait for the next one. See the
[review contract and examples](./review.md#inspect-changes-with-context).
