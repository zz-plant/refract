<div align="center">

<img src="assets/brand/refract-logo.svg" width="96" alt="">

# Refract

**`git log` for Wikipedia.**

See how a page's sentences, citations, and structure changed, revision by revision, as data you can check. Runs locally, with no API key or model.

[Documentation](https://zz-plant.github.io/refract/) · [CLI reference](https://zz-plant.github.io/refract/cli/) · [Compared to XTools and WikiBlame](https://zz-plant.github.io/refract/compare/)

[![CI](https://github.com/refract-org/refract/actions/workflows/ci.yml/badge.svg)](https://github.com/refract-org/refract/actions/workflows/ci.yml)
[![Version](https://img.shields.io/github/v/release/refract-org/refract)](https://github.com/refract-org/refract/releases)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-0f172a.svg)](./LICENSE)

</div>

## Watch Pluto stop being a planet

On 24 August 2006, the International Astronomical Union reclassified Pluto as a dwarf planet. Wikipedia's Pluto article went through 43 revisions in under an hour that afternoon. Here is what Refract reports for its first sentence:

| UTC | First sentence | Source |
|-----|----------------|--------|
| 13:39 | Pluto **is** the ninth and smallest of the traditional planets of the Solar system, though its status as a planet has been disputed… | [revision](https://en.wikipedia.org/w/index.php?oldid=71593043) |
| 13:40 | Pluto **is** the ninth and smallest of the traditional planets of the Solar system, but on August 24, 2006 it was 'demoted'… | [diff](https://en.wikipedia.org/w/index.php?diff=71593165&oldid=71593043) |
| 13:41 | Pluto **was until recently considered** the ninth… | [diff](https://en.wikipedia.org/w/index.php?diff=71593296&oldid=71593165) |
| 13:59 | Pluto **is considered** the ninth and smallest of the traditional planets of the Solar system, except by the IAU… | [diff](https://en.wikipedia.org/w/index.php?diff=71595967&oldid=71595813) |
| 14:09 | Pluto **is widely considered** the ninth… | [diff](https://en.wikipedia.org/w/index.php?diff=71597482&oldid=71597389) |
| 14:10 | Pluto **was considered** the ninth… | [diff](https://en.wikipedia.org/w/index.php?diff=71597671&oldid=71597482) |
| 14:20 | Pluto **at one time was considered** the ninth… | [diff](https://en.wikipedia.org/w/index.php?diff=71599252&oldid=71599033) |
| 14:37 | Pluto **was considered** the ninth and smallest of the planets of the Solar system… | [diff](https://en.wikipedia.org/w/index.php?diff=71601937&oldid=71601076) |

Rows are excerpts and skip the edits between them. [Captured events](./docs/examples/pluto-events.ndjson) · [Walkthrough](./docs/example-output.md). Article text by Wikipedia contributors, [CC BY-SA](https://creativecommons.org/licenses/by-sa/4.0/).

Follow that sentence yourself (Node.js 20+ and network access). This prints it from each of the 43 revisions:

```bash
npx @refract-org/cli claim Pluto --text "ninth and smallest" --from 71593043 --to 71601937
```

Browse every change from that hour as a timeline. Fetching takes about a minute, then your browser opens:

```bash
npx @refract-org/cli explore Pluto --from 71593043 --to 71601937
```

Refract reports what changed. Why it changed, and whether that matters, is for you to judge.

## Who it's for

- **Researchers and journalists** who need to show when a statement appeared, changed, or lost its citation.
- **Developers feeding wiki content to RAG pipelines or agents** who need change events alongside the current text.
- **Anyone who relies on a set of wiki pages** and wants to see what changed since they last checked.

Refract reads Wikipedia and any other MediaWiki wiki, and versioned documents you already have: a file's history in a Git repository (`--git`) or a folder of dated copies in HTML, Markdown or text (`--snapshots`). It does not crawl the web; `--wayback` reads the Internet Archive's copies of one page. Events carry no editor identity: editor names in edit summaries are replaced with `[editor]` before the text reaches an event ([details](./docs/events.md#edit-summaries-carry-no-editor-names)), and the [misuse policy](./MISUSE_POLICY.md) rules out editor targeting.

## Questions it answers

| Your question | Command | What you receive | Start here |
|---------------|---------|------------------|------------|
| “What changed in my pages since my last review?” | `refract review` | Pending changes with full text, source links, coverage, and explicit acknowledgment | [Review changes to wiki pages you rely on](./docs/review.md) |
| “When did this text appear, change, or disappear?” | `refract claim` | Candidate text, match kind, latest revision, and status within the fetched revisions | [Inspect changes to a passage](./docs/recipes.md#inspect-changes-to-a-passage) |
| “What did the page say at an earlier date?” | `refract snapshot` | A text preview and revision ID at or before the requested date | [Inspect an earlier record](./docs/recipes.md#inspect-an-earlier-record) |
| “How did this document change, outside any wiki?” | `refract analyze <file> --git <repo>` or `--snapshots <dir>` | The same events, from each commit that changed the file or each dated copy | [Versioned text you already own](./docs/usage.md#versioned-text-you-already-own) |
| “My application needs changes as data.” | `refract export` | NDJSON events to filter, store, or pass to your review process | [Build a review feed](./docs/recipes.md#build-a-review-feed) |

## Install

```bash
npm install -g @refract-org/cli
refract analyze "Bitcoin" --depth detailed --json
```

This reads the page's latest 20 revisions. Use a **page title**, not a URL. For another wiki, pass its `api.php` endpoint with `--api`.

[Choose a history range and output mode](./docs/usage.md) · [Install compatibility](./COMPATIBILITY.md)

## All commands

| Command | What it answers |
|---------|-----------------|
| [`refract init`](./apps/docs/src/content/docs/cli.md#refract-init) | What does Refract report? Runs on a bundled fictional history, offline |
| [`refract analyze`](./apps/docs/src/content/docs/cli.md#refract-analyze) | What changed across a page's history, as events |
| [`refract review`](./apps/docs/src/content/docs/cli.md#refract-review) | What changed in my pages since I last acknowledged a review |
| [`refract claim`](./apps/docs/src/content/docs/cli.md#refract-claim) | When did this passage appear, change or disappear |
| [`refract field`](./apps/docs/src/content/docs/cli.md#refract-field) | How did an infobox or other template parameter change |
| [`refract linksearch`](./apps/docs/src/content/docs/cli.md#refract-linksearch) | Which pages link to a domain, as a list for `--pages-file` |
| [`refract snapshot`](./apps/docs/src/content/docs/cli.md#refract-snapshot) | What did the page say at the end of a date |
| [`refract drift`](./apps/docs/src/content/docs/cli.md#refract-drift) | How did a page's governance signals (bots, protection, revert asymmetry) move |
| [`refract export`](./apps/docs/src/content/docs/cli.md#refract-export) | The analysis as JSON, NDJSON, CSV, HTML or Parquet, optionally as a verification bundle |
| [`refract verify`](./apps/docs/src/content/docs/cli.md#refract-verify) | Do a bundle's events, manifest hash, Merkle root and proofs agree |
| [`refract delegation`](./apps/docs/src/content/docs/cli.md#refract-delegation) | Discrepancy records (STD-07) for another system to read |
| [`refract watch`](./apps/docs/src/content/docs/cli.md#refract-watch) | New edits to a page, as they are polled |
| [`refract stream`](./apps/docs/src/content/docs/cli.md#refract-stream) | Wikipedia edits live, from Wikimedia's event stream |
| [`refract cron`](./apps/docs/src/content/docs/cli.md#refract-cron) | Did any page in a list gain events since the last run (exit 1 if so) |
| [`refract visualize`](./apps/docs/src/content/docs/cli.md#refract-visualize) | The evidence graph as a Mermaid or DOT diagram |
| [`refract explore`](./apps/docs/src/content/docs/cli.md#refract-explore) | A local browser view: timeline, evidence table and diffs |
| [`refract diff`](./apps/docs/src/content/docs/cli.md#refract-diff) | How the same topic differs across language editions or wikis |
| [`refract eval`](./apps/docs/src/content/docs/cli.md#refract-eval) | How the analyzers score on benchmark pages or ground truth |
| [`refract classify`](./apps/docs/src/content/docs/cli.md#refract-classify) | What one observation boundary resolves to, by rule or an inference provider |
| [`refract mcp`](./apps/docs/src/content/docs/cli.md#refract-mcp) | Refract's tools for an AI agent, over MCP |

## Try it offline

`init` runs the analyzers on a bundled **fictional** library history and makes no wiki requests:

```bash
npx @refract-org/cli init
```

![Three observations from the fictional Rivergate Library sample: changed wording, removed reference, and returned text](./docs/examples/onboarding.svg)

`review` keeps changes pending until you acknowledge an inspected report, then compares later runs against that point:

```bash
npx @refract-org/cli review --sample --from 1 --state-dir ./review-state
```

[Review changes to wiki pages you rely on](./docs/review.md) · [Captured review](./docs/examples/review.md) · [Offline recipe](./docs/recipes.md#try-the-offline-walkthrough)

## What Refract captures

| Part of the record | Examples |
|--------------------|----------|
| Sentences | First observed, modified, removed, reintroduced |
| Citations | Added, removed, replaced |
| Document structure | Section changes, lead/body changes, page moves |
| Links, categories, templates | Added, removed, template parameters changed |
| Revision activity | Revert patterns and edit clusters, and the kind of account behind an edit (registered, IP, temporary or bot, and a rough account age), never its name |
| Talk pages and access controls | Nearby talk-page activity and protection changes |

Events can carry deterministic enrichment fields such as change magnitude, extracted terms, and certainty-marker counts. [Event reference](./docs/events.md) · [The kind of account behind an edit](./docs/events.md#the-kind-of-account-behind-an-edit)

## How it works

Refract compares revisions under deterministic rules and makes no model calls. The same captured inputs, analyzer versions, and configuration produce the same events; export timestamps can differ. Coverage is limited to the analyzed revisions and the matching rules.

A citation does not establish that a statement is supported, and changed wording does not establish that editors disputed it. Your application decides what the events mean.

[Architecture](./ARCHITECTURE.md) · [Claim-state timelines](./docs/concepts/claim-state-timelines.md) · [Repository boundary](./docs/repository-boundary.md) · [Share or check a result](./docs/recipes.md#share-or-check-what-you-found)

## Use it in your application

| Interface | Use it when | Example |
|-----------|-------------|---------|
| CLI | You want to inspect or export a page's history | `refract export "Bitcoin" --from 369361755 --to 369393212 --format ndjson` |
| Libraries | You already fetch revisions or own versioned text inputs | `buildRevisionEvents(revisions, { depth: "detailed" })` |
| MCP | An agent needs to request histories and receive structured observations | `refract mcp` |
| Python | You work in Python and want events as dataclasses, DataFrames, or LangChain documents | `pip install "git+https://github.com/refract-org/refract.git#subdirectory=clients/python"` |
| Agent skill | Your coding agent should know which command answers which question | `cp -R skills/refract ~/.claude/skills/` |
| Viewer | You want to browse an exported file in a browser | [Hosted viewer](https://zz-plant.github.io/refract/viewer/); source in [`apps/ui`](./apps/ui) |

[Library adapter and data integrations](./docs/integrations.md) · [MCP setup](./docs/mcp.md) · [Agent skill](./skills/refract/SKILL.md) · [Private wiki access](./docs/usage.md#other-mediawiki-instances)

## Development and testing

```bash
git clone https://github.com/refract-org/refract.git
cd refract
bun install
bun run build
bun run test
bun run lint
```

The apps are workspaces with their own checks, run from their directories: `bun run lint`, `bun run test` and `bun run build` in `apps/docs` or `apps/ui`. The Python adapter uses Hatch and pytest in `clients/python`. CI runs them in `docs-site.yml`, `viewer.yml` and `python.yml`, separately from the engine gate.

| Package | Role |
|---------|------|
| `@refract-org/evidence-graph` | Types, schemas, identity and verification primitives |
| `@refract-org/ingestion` | MediaWiki access, pagination, retries, and authentication |
| `@refract-org/analyzers` | Deterministic revision comparisons and enrichment |
| `@refract-org/cli` | Commands and the local browser explorer |
| `@refract-org/mcp` | MCP library; the executable is `refract mcp` from the CLI |
| `@refract-org/persistence` | Local SQLite persistence; not published |
| `@refract-org/eval` | Evaluation harness and independently sourced labels |

[Runnable examples](./examples/README.md) · [Benchmark corpus](./BENCHMARK.md) · [Repository map and related projects](./docs/repositories.md)

## License

AGPL-3.0. See [LICENSE](./LICENSE).

If you modify this software and deploy it as a network service, you must release
your modifications.

**Commercial use:** NextConsensus offers commercial licenses for proprietary
integration without AGPL obligations. See [nextconsensus.com](https://nextconsensus.com).

## Community

- [Contributing](./CONTRIBUTING.md) — how to get started
- [Roadmap](./ROADMAP.md) — what is being worked on
- [Discussions](https://github.com/refract-org/refract/discussions) — questions, ideas
- [Code of Conduct](./.github/CODE_OF_CONDUCT.md)
- [Security](./.github/SECURITY.md)
- [Changelog](./CHANGELOG.md)
- [Cite this software](./CITATION.cff)
