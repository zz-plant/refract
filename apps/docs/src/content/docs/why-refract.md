---
title: "Why Refract?"
description: "Refract turns revision histories into deterministic, verifiable events: what changed, when, and which revision, as data you can check."
---

Refract turns revision histories into deterministic, verifiable events: what changed, when, and which revision, as data you can check.

## What Refract is

Refract is an open observation engine for versioned public knowledge. It reads a page's revision history and reports what changed between revisions as typed events: sentences introduced, removed or reworded; citations added, dropped or replaced; templates, sections, links, categories, reverts, talk-page threads, protection changes and hidden revisions. Every event carries the revision pair, section, timestamp and facts that produced it. The same revisions, analyzer version and settings produce the same output, byte for byte; no model is required.

It is infrastructure, not an answer engine. It shows what changed and leaves the meaning to you or your application.

## The problem it solves

Public knowledge is edited continuously, but its change record is hard to use. A page history shows one diff at a time. Editor analytics describe who edited or how much. Current-page APIs and RAG retrievers return the latest text and drop the history. Raw dumps preserve everything and explain nothing. Anyone who needs a reliable answer to "what changed, when, and where?" has to assemble a scraper, a wikitext parser, a diff pipeline and a provenance scheme — and every team's version disagrees with the next.

Refract turns that repeated work into a shared observation layer: one deterministic event model, one set of source adapters, one verification story.

## Where it fits in the ecosystem

Refract sits between revision sources and the people and systems that depend on them:

| Layer | Examples | What it does |
|---|---|---|
| Sources | MediaWiki APIs (Wikipedia, Fandom, any MediaWiki wiki), XML dumps, Wayback snapshots, Git histories, dated HTML/Markdown/text copies | Hold the raw revisions |
| **Observation** | **Refract** | **Turns revisions into typed, provenance-carrying events; verifies and exports them** |
| Consumers | Researchers and journalists, review workflows, RAG and agent pipelines, data tools (DuckDB, pandas, Parquet/SQLite), model evaluations, domain applications | Decide what a change means and what to do about it |

Open downstream examples include [NextConsensus](https://nextconsensus.com), a commercial healthcare application built on Refract, and ism.wiki, a public record of how definitions changed. Both keep their interpretation, domain logic and presentation downstream; Refract stays domain-neutral. See [how Refract relates to NextConsensus](https://github.com/zz-plant/refract/blob/main/docs/refract-and-nextconsensus.md), [how ism.wiki uses Refract](https://github.com/zz-plant/refract/blob/main/docs/refract-and-ism-wiki.md) and [the repository boundary](https://github.com/zz-plant/refract/blob/main/docs/repository-boundary.md).

Refract is not a fact-checker, a truth engine, an editor-attribution tool, a sentiment analyzer, a predictor, or an automated editor. Those are legitimate jobs for other layers.

## Why the world is worse off without it

- **The public record is harder to audit.** When a sentence, citation or section changes, the trail back to the revision and the facts is buried in raw diffs. A shared, reproducible record makes claims about change checkable by anyone.
- **Every team pays the same tax.** Without a common engine, each project rebuilds wiki parsing, diff classification and provenance, with different bugs and incompatible outputs.
- **RAG and agents lose the history.** Retrieval returns current text as if it had always said that. Refract exposes whether a passage is stable, contested, new or removed.
- **Evaluations lack dated ground truth.** Without a record of what was public at a cutoff, leakage, provenance and recency tests become guesswork.
- **Silent changes go unnoticed.** Teams relying on a set of pages miss removals, rewrites and citation churn unless something tracks the difference.
- **Closed tools ask for trust without inspection.** An open, testable observation layer lets anyone read the rules, reproduce the output and fork it.

## Why it is hard to build something better

A better replacement would have to match more than a diff function:

- **Correctness on real histories.** Wikitext is messy and MediaWiki is large: templates and refs, multilingual text, redirects, moves, hidden revisions, protection logs, talk pages, malformed markup and adversarial inputs. Years of edge cases live in the analyzers and their tests.
- **A stable contract.** 27 event types, versioned schemas, deterministic event identities, published JSON Schema and packages that downstream code can depend on without re-reading internals.
- **Reproducibility and verification.** Byte-identical output for the same inputs and version, replay manifests, Merkle proofs, signed bundles and offline verification — not a fresh model call each run.
- **Privacy by default.** No editor names or IPs in events, run-scoped pseudonyms, and only coarse account class and age metadata.
- **A real distribution surface.** CLI, Node/Bun packages, Python SDK, MCP stdio and HTTP, browser viewer, Docker and standalone binaries on macOS, Linux and Windows.
- **An open boundary and an ecosystem.** AGPL-3.0 keeps improvements in the open; downstream users such as NextConsensus and ism.wiki exercise the engine on real problems and upstream general fixes. A closed replacement would ask the world to trust the record without seeing how it is made.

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
