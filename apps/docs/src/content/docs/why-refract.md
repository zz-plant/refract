---
title: "Why Refract?"
description: "With Refract you can see what changed on a wiki page, when, and in which revision, without clicking through the page history one diff at a time."
---

With Refract you can see what changed on a wiki page, when, and in which revision,
without clicking through the page history one diff at a time.

## Who this is for

### Journalists and researchers

You're tracing how a claim about a person, company, event, or policy changed on
Wikipedia over time. You can see when a sentence first appeared, when sources were
added or removed, when edits were reverted, and whether people were discussing it on
the talk page.

```bash
refract claim "Theranos" --text "revolutionary blood testing"
```

This looks through the latest 50 revisions and prints the matching sentence from each
one that has it, with the revision ID. Use `--from` and `--to` for an earlier range. For
the citation and template changes around the passage, run `refract analyze` over the
same range.

### Data scientists and OSINT analysts

You want page histories as data you can query, without writing a scraper or a parser
first. The output is standard NDJSON, so it loads straight into DuckDB, pandas, or any
other tool that reads JSON.

```bash
refract analyze "Bitcoin" --from 369361755 --to 369393212 --json > bitcoin.jsonl
duckdb -c "SELECT \"eventType\", count(*) FROM 'bitcoin.jsonl' GROUP BY 1 ORDER BY 2 DESC"
```

### ML engineers building RAG or training data

You want to know how far to trust the text you retrieve. Has this sentence stayed the
same, or does it keep changing? Is its source still in the article? The events show when
a sentence first appeared, changed, or was removed, and you can turn that into a
stability score for ranking results.

```python
# Sentences first seen in the analyzed range and never removed within it
removed = set(df[df["eventType"] == "sentence_removed"]["before"])
first_seen = df[df["eventType"] == "sentence_first_seen"]
stable_claims = first_seen[~first_seen["after"].isin(removed)]
```

### Regulatory and policy monitors

You're watching drug safety pages, guideline entries, or policy language for early signs
that something is shifting. Put `refract cron` on a schedule and get a notification when
a page changes: a citation removed, a dispute template added, a section reorganized.

```bash
refract cron pages.txt --notify-webhook https://hooks.example.com/refract
```

### AI agent developers

You want your agent to look up how a page changed. `refract mcp` starts a server that
any MCP client can connect to, and your agent can then call `analyze`, `claim`, and
`export` directly. You don't need an API key.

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

### Fan wiki maintainers

People disagree about your wiki's canon, and headcanon, fan edits, and retcons get
written over established lore. You can see when a character's backstory changed, when a
page moved to another category, or where two wikis tell the story differently.

```bash
refract diff "Darth_Vader" \
  --wiki-a https://lego.fandom.com/api.php \
  --wiki-b https://battlefront.fandom.com/api.php \
  --depth brief
```

## What makes Refract different

| Refract | Alternatives |
|---------|-------------|
| **Repeatable**: the same input gives the same output on every run, byte for byte | Most tools rely on model calls, sampling, or steps you can't repeat exactly |
| **Traceable**: every event has its revision pair, section, and timestamp, and the facts that triggered it | Most tools don't show where a result came from |
| **27 kinds of change**: sentences, citations, templates, reverts, sections, categories, wikilinks, talk pages, edit clusters, protection changes | Most tools track one to three |
| **A model only where you want one**: the defaults work offline, and you can replace any analyzer threshold with a function of your own | Most tools use a model for everything or for nothing |
| **Hashes to check against**: evidence bundles have a SHA-256 hash, and replay manifests have a Merkle root | Most tools export nothing to check a copy against |
| **Works with AI agents**: the MCP server is built in | Most tools have no agent integration |

## When to use something else

- **You need alerts within a second**: `cron` and `watch` check for edits at intervals. Use a MediaWiki webhook if you need sub-second latency.
- **You need sentiment analysis**: there's no scoring or ranking of what editors meant. Use a separate sentiment tool.
- **You need to know who wrote what**: the events don't identify editors. Use a diff analytics tool if you need per-editor attribution.
- **You need fact-checking**: you'll see that a sentence changed, but you'll have to check for yourself whether it's correct.

## Try it

```bash
# Brief analysis
npx @refract-org/cli analyze "Earth" --depth brief

# Detailed analysis of one revision range
npx @refract-org/cli analyze "Bitcoin" --from 369361755 --to 369393212 --depth detailed --json

# Browse the same changes in your browser
refract explore "Bitcoin" --from 369361755 --to 369393212
```

The [complete workflow](complete-workflow.md) walks through one use case in 5 steps.
