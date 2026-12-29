---
title: "Why Refract?"
description: "Refract turns revision histories into deterministic, verifiable events: what changed, when, and which revision, as data you can check."
---

Refract turns revision histories into deterministic, verifiable events: what changed, when, and which revision, as data you can check.

## What Refract is

Refract is an open observation engine for versioned public knowledge. It reads a page's revision history and reports what changed between revisions as typed events: sentences introduced, removed or reworded; citations added, dropped or replaced; templates, sections, links, categories, reverts, talk-page threads, protection changes and hidden revisions. Every event has its revision pair, section and timestamp, and the facts that produced it. The same revisions, analyzer version and settings produce the same output, byte for byte; no model is required.

It shows what changed. What a change means is up to you or your application.

## The problem it solves

Public pages change all the time, and it's hard to work with the record of those changes. A page history shows one diff at a time. Editor analytics say who edited, or how much. APIs that return the current page, and the RAG systems that read them, drop the history. Raw dumps keep everything and explain nothing. To find out what changed, when, and where, you have to build a scraper, a wikitext parser, a diff pipeline and a way to record where each result came from. Every team that does this gets slightly different answers.

Refract does that work once. Everyone who uses it gets the same event model, the same source adapters and the same way to check the results.

## Where it fits in the ecosystem

Refract sits between revision sources and the people and systems that depend on them:

| Layer | Examples | What it does |
|---|---|---|
| Sources | MediaWiki APIs (Wikipedia, Fandom, any MediaWiki wiki), XML dumps, Wayback snapshots, Git histories, dated HTML/Markdown/text copies | Hold the raw revisions |
| **Observation** | **Refract** | **Turns revisions into typed events that say where they came from; verifies and exports them** |
| Consumers | Researchers and journalists, review workflows, RAG and agent pipelines, data tools (DuckDB, pandas, Parquet/SQLite), model evaluations, domain applications | Decide what a change means and what to do about it |

Open downstream examples include [NextConsensus](https://nextconsensus.com), a commercial healthcare application built on Refract, and ism.wiki, a public record of how definitions changed. Both keep their interpretation, domain logic and presentation in their own code, and Refract stays domain-neutral. See [how Refract relates to NextConsensus](https://github.com/zz-plant/refract/blob/main/docs/refract-and-nextconsensus.md), [how ism.wiki uses Refract](https://github.com/zz-plant/refract/blob/main/docs/refract-and-ism-wiki.md) and [the repository boundary](https://github.com/zz-plant/refract/blob/main/docs/repository-boundary.md).

Refract is not a fact-checker, a truth engine, an editor-attribution tool, a sentiment analyzer, a predictor, or an automated editor. Use other tools for those jobs.

## What it makes easier

- **Checking a change.** The trail from a changed sentence, citation or section back to its revision is usually buried in raw diffs. Here it's part of the event, and anyone can reproduce it.
- **Starting a project.** You don't have to write your own wiki parsing, diff classification and source tracking, or reconcile your output with someone else's.
- **Retrieval.** RAG systems return the current text as if the page had always said that. The events show whether a passage is stable, contested, new or removed.
- **Testing models.** Tests for leakage, sourcing and recency need a record of what was public on a given date.
- **Watching pages.** Without something tracking the differences, it's easy to miss a removal, a rewrite or a changed citation on a page you rely on.
- **Checking the tool.** The code is open, so you can read the rules, reproduce the output, or fork it.

## What it handles

- **Real histories**: templates and refs, multilingual text, redirects, moves, hidden revisions, protection logs, talk pages, malformed markup and adversarial inputs.
- **A stable format**: 27 event types, versioned schemas, event IDs that stay the same from run to run, and a published JSON Schema.
- **Verification**: byte-identical output for the same inputs and version, replay manifests, Merkle proofs, signed bundles, and offline checks.
- **Privacy**: events contain no editor names or IPs. Pseudonyms last for one run, and only a coarse account class and age are recorded.
- **Ways to run it**: CLI, Node/Bun packages, Python SDK, MCP over stdio and HTTP, browser viewer, Docker, and standalone binaries for macOS, Linux and Windows.
- **License**: AGPL-3.0, which keeps improvements open. NextConsensus and ism.wiki run it on real problems and send general fixes back.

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
| **Works with AI agents**: stdio and Streamable HTTP MCP are built in | Most tools have no agent integration |

## When to use something else

- **You need alerts within a second**: `cron` and `watch` check for edits at intervals. Use a MediaWiki webhook if you need sub-second latency.
- **You need sentiment analysis**: there's no scoring or ranking of what editors meant. Use a separate sentiment tool.
- **You need to know who wrote what**: the events don't identify editors. Use a diff analytics tool if you need per-editor attribution.
- **You need fact-checking**: you'll see that a sentence changed, but you'll have to check whether it's correct.

## Try it

```bash
# Brief analysis
npx @refract-org/cli analyze "Earth" --depth brief

# Detailed analysis of one revision range
npx @refract-org/cli analyze "Bitcoin" --from 369361755 --to 369393212 --depth detailed --json

# Browse the same changes in your browser
refract explore "Bitcoin" --from 369361755 --to 369393212
```

The [complete workflow](complete-workflow.md) walks through one use case in 5 steps. For how Refract compares with other history tools, see [Compare to alternatives](compare.md).
