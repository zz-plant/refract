<div align="center">

<img src="assets/brand/refract-logo.svg" width="96" alt="">

# Refract

**`git log` for public knowledge.**

See how a page's sentences, citations, and structure changed, revision by revision, as data you can check. It runs on your own computer, with no API key or AI model.

[Documentation](https://zz-plant.github.io/refract/) · [Why Refract exists](https://zz-plant.github.io/refract/why-refract/) · [CLI reference](https://zz-plant.github.io/refract/cli/) · [Compared to XTools and WikiBlame](https://zz-plant.github.io/refract/compare/)

[![CI](https://github.com/zz-plant/refract/actions/workflows/ci.yml/badge.svg)](https://github.com/zz-plant/refract/actions/workflows/ci.yml)
[![Version](https://img.shields.io/github/v/release/zz-plant/refract)](https://github.com/zz-plant/refract/releases)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-0f172a.svg)](./LICENSE)

</div>

## Watch Pluto stop being a planet

On 24 August 2006, the International Astronomical Union reclassified Pluto as a dwarf planet. Wikipedia's Pluto article went through 43 revisions in under an hour that afternoon. Here's how the first sentence changed along the way:

![Eight versions of the first sentence of Wikipedia's Pluto article, each shown at the minute it was saved on August 24, 2006. It starts as "Pluto is the ninth and smallest" at 13:39 UTC and ends as "Pluto was considered the ninth and smallest" at 14:37. The table below has every version.](./docs/examples/pluto.svg)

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

These are excerpts, with some of the edits in between left out. [Full set of changes](./docs/examples/pluto-events.ndjson) · [Walkthrough](./docs/example-output.md). Article text by Wikipedia contributors, [CC BY-SA](https://creativecommons.org/licenses/by-sa/4.0/).

To see that sentence in all 43 revisions, run this (you'll need Node.js 20+ and an internet connection):

```bash
npx @refract-org/cli claim Pluto --text "ninth and smallest" --from 71593043 --to 71601937
```

Or browse every change from that hour as a timeline. It takes about a minute to fetch, then opens in your browser:

```bash
npx @refract-org/cli explore Pluto --from 71593043 --to 71601937
```

You'll see what changed, but not why.

## What Refract is — and why it exists

**Refract is an open, deterministic observation engine for versioned public knowledge.** It reads a page's revision history and emits typed events: a sentence introduced, removed or reworded; a citation added, dropped or replaced; a template, section, link, category, revert, talk-page thread, protection change or hidden revision. Every event carries its revision pair, section, timestamp and the facts that triggered it. Run the same version on the same revisions and you get the same output, byte for byte.

It reads MediaWiki APIs (Wikipedia, Fandom and any other MediaWiki wiki), XML dumps, Wayback snapshots, Git histories and dated copies. It stops at observation: truth, importance and action belong downstream.

**Why it exists.** Public knowledge changes constantly, but the record of those changes is trapped in raw diffs. Wikipedia's own tools show the current page, one diff at a time, or statistics about editors. [WikiWho](https://www.mediawiki.org/wiki/WikiWho) traces who added or removed each word. Neither gives you a reusable, machine-readable account of what changed across a history: which citation was dropped, which sentence was reworded, which edit was reverted. Teams that need that record end up writing their own scrapers and diff parsers, and their answers to "when did this change?" are hard to compare or check. Refract gives that layer to everyone, in the open: 27 event types with versioned schemas and stable identities, byte-reproducible output, replay manifests and Merkle proofs, and privacy-preserving defaults.

## Who it's for

- **Researchers and journalists** who need to show when a statement appeared, changed, or lost its citation.
- **Developers feeding wiki content to RAG pipelines or agents** who want the history of a page as well as its current text.
- **Anyone who relies on a set of wiki pages** and wants to see what changed since they last checked.
- **Teams building domain applications on top of revision history**, such as NextConsensus and ism.wiki, who need a neutral observation layer they can trust and inspect.

You can run it on Wikipedia or any other MediaWiki wiki, and on documents you already have: a file's history in a Git repository (`--git`), or a folder of dated copies in HTML, Markdown or text (`--snapshots`). It doesn't crawl the web, but `--wayback` reads the Internet Archive's copies of one page.

The changes don't say who made them. Editor names in edit summaries are replaced with `[editor]` ([details](./docs/events.md#edit-summaries-carry-no-editor-names)), and the [misuse policy](./MISUSE_POLICY.md) rules out targeting editors.

## Install

```bash
npm install -g @refract-org/cli
refract analyze "Bitcoin" --depth detailed --json
```

This reads the page's latest 20 revisions. Give it a **page title**, not a URL. For another wiki, add `--api` with the address of its `api.php`.

On macOS or Linux with Homebrew: `brew install zz-plant/tap/refract`.

No Node.js? Use a standalone binary for macOS, Linux or Windows (smoke-tested on each platform), Docker, or the install scripts in [`scripts/`](./scripts): `curl -fsSL https://raw.githubusercontent.com/zz-plant/refract/main/scripts/install.sh | sh` on macOS/Linux, or `scripts/install.ps1` on Windows.

[Choose a history range and output mode](./docs/usage.md) · [Platform compatibility](./apps/docs/src/content/docs/compatibility.md) · [Package version matrix](./COMPATIBILITY.md)

## Try it offline

`init` runs on the **fictional** history of a library's page, so you can see the output without going online:

```bash
npx @refract-org/cli init
```

![Three observations from the fictional Rivergate Library sample: changed wording, removed reference, and returned text](./docs/examples/onboarding.svg)

`review` keeps changes on your list until you mark a report as reviewed. The next run starts from there:

```bash
npx @refract-org/cli review --sample --from 1 --state-dir ./review-state
```

[Review changes to wiki pages you rely on](./docs/review.md) · [Captured review](./docs/examples/review.md) · [Offline recipe](./docs/recipes.md#try-the-offline-walkthrough)

## What you can ask

| Your question | Command | What you get | Start here |
|---------------|---------|------------------|------------|
| “What changed in my pages since my last review?” | `refract review` | The changes you haven't reviewed yet, in full, with links to the source and a note of anything that couldn't be read | [Review changes to wiki pages you rely on](./docs/review.md) |
| “When did this text appear, change, or disappear?” | `refract claim` | The matching sentence in each revision, how close the match is, and whether it's still there | [Inspect changes to a passage](./docs/recipes.md#inspect-changes-to-a-passage) |
| “What did the page say at an earlier date?” | `refract snapshot` | The page's text at the end of that date, shortened, with its revision ID | [Inspect an earlier record](./docs/recipes.md#inspect-an-earlier-record) |
| “How did this document change? It isn't on a wiki.” | `refract analyze <file> --git <repo>` or `--snapshots <dir>` | The same kinds of changes, from each commit to the file or each dated copy | [Versioned text you already own](./docs/usage.md#versioned-text-you-already-own) |
| “Can I get the changes as data?” | `refract export` | NDJSON, one change per line, to filter, store, or load into your own tools | [Build a review feed](./docs/recipes.md#build-a-review-feed) |

## What it picks up

| Part of the page | Examples |
|--------------------|----------|
| Sentences | First observed, modified, removed, reintroduced |
| Citations | Added, removed, replaced |
| Document structure | Section changes, lead/body changes, page moves |
| Links, categories, templates | Added, removed, template parameters changed |
| Revision activity | Revert patterns and edit clusters, and the kind of account behind an edit (registered, IP, temporary or bot, and a rough account age), never its name |
| Talk pages and access controls | Nearby talk-page activity and protection changes |

Each change can also include a few rule-based extras, such as how big the edit was, its key terms, and counts of certain or hedging words. [Event reference](./docs/events.md) · [The kind of account behind an edit](./docs/events.md#the-kind-of-account-behind-an-edit)

## How it works

Refract compares each revision with the one before it using fixed rules, with no model calls. Run the same version on the same revisions with the same settings and you get the same changes, though export timestamps can differ. Anything outside the revisions you analyzed, or that the matching rules miss, won't show up.

A citation doesn't prove that the source backs up the sentence, and new wording doesn't prove that editors were arguing about it.

[Architecture](./ARCHITECTURE.md) · [Claim-state timelines](./docs/concepts/claim-state-timelines.md) · [Repository boundary](./docs/repository-boundary.md) · [Share or check a result](./docs/recipes.md#share-or-check-what-you-found)

## Use it in your application

| Interface | Use it when | Example |
|-----------|-------------|---------|
| CLI | You want to look through a page's history, or export it | `refract export "Bitcoin" --from 369361755 --to 369393212 --format ndjson` |
| Libraries | You already fetch revisions, or have your own versioned text | `buildRevisionEvents(revisions, { depth: "detailed" })` |
| MCP | You want an AI agent to look up page histories | `refract mcp` (stdio), `npx -y @refract-org/mcp`, or `refract mcp --http 3000` (Streamable HTTP) |
| Python | You work in Python and want events as dataclasses, DataFrames, or LangChain documents | `refract-py` (sync `Refract` and async `AsyncRefract`; [install from git until PyPI publish is enabled](./clients/python/README.md)) |
| Agent skill | You want your coding agent to pick the right command | `npx skills add zz-plant/refract -g` |
| Viewer | You want to browse an exported file in a browser | [Hosted viewer](https://zz-plant.github.io/refract/viewer/); source in [`apps/ui`](./apps/ui) |

The viewer, showing its sample data:

[![Refract's viewer with three numbered marks. 1: a selected event in the revision timeline, a sentence that was modified. 2: the word-level diff for that event, with removed words struck through and added words in green. 3: a chart of citations added, removed and replaced.](./docs/images/viewer.png)](https://zz-plant.github.io/refract/viewer/)

**1** Every change, in order. **2** What changed in the one you picked, word by word. **3** Citations added, removed and replaced.

[Library adapter and data integrations](./docs/integrations.md) · [MCP setup](./docs/mcp.md) · [Agent skill](./skills/refract/SKILL.md) · [Private wiki access](./docs/usage.md#other-mediawiki-instances)

## All commands

| Command | What you get |
|---------|-----------------|
| [`refract init`](./apps/docs/src/content/docs/cli.md#refract-init) | A quick tour of the output, using a made-up page history, offline |
| [`refract analyze`](./apps/docs/src/content/docs/cli.md#refract-analyze) | Everything that changed across a page's history |
| [`refract review`](./apps/docs/src/content/docs/cli.md#refract-review) | What changed in your pages since your last review |
| [`refract claim`](./apps/docs/src/content/docs/cli.md#refract-claim) | When a passage appeared, changed or disappeared |
| [`refract field`](./apps/docs/src/content/docs/cli.md#refract-field) | How a value in an infobox or other template changed |
| [`refract linksearch`](./apps/docs/src/content/docs/cli.md#refract-linksearch) | The pages that link to a domain, as a list for `--pages-file` |
| [`refract snapshot`](./apps/docs/src/content/docs/cli.md#refract-snapshot) | What the page said at the end of a given date |
| [`refract drift`](./apps/docs/src/content/docs/cli.md#refract-drift) | How a page's governance signals shifted (bots, protection, revert asymmetry) |
| [`refract export`](./apps/docs/src/content/docs/cli.md#refract-export) | The analysis as JSON, NDJSON, CSV, HTML, Parquet or SQLite, optionally as a verification bundle |
| [`refract verify`](./apps/docs/src/content/docs/cli.md#refract-verify) | Whether a bundle's events, manifest hash, Merkle root and proofs agree |
| [`refract delegation`](./apps/docs/src/content/docs/cli.md#refract-delegation) | Discrepancy records (STD-07) for another system to read |
| [`refract watch`](./apps/docs/src/content/docs/cli.md#refract-watch) | New edits to a page, checked for every minute |
| [`refract stream`](./apps/docs/src/content/docs/cli.md#refract-stream) | Wikipedia edits live, from Wikimedia's event stream |
| [`refract cron`](./apps/docs/src/content/docs/cli.md#refract-cron) | Whether anything changed on a list of pages since the last run (exit 1 if so) |
| [`refract visualize`](./apps/docs/src/content/docs/cli.md#refract-visualize) | The evidence graph as a Mermaid or DOT diagram |
| [`refract explore`](./apps/docs/src/content/docs/cli.md#refract-explore) | A local browser view: timeline, evidence table and diffs |
| [`refract diff`](./apps/docs/src/content/docs/cli.md#refract-diff) | How the same topic differs across language editions or wikis |
| [`refract eval`](./apps/docs/src/content/docs/cli.md#refract-eval) | How the analyzers score on benchmark pages or ground truth |
| [`refract classify`](./apps/docs/src/content/docs/cli.md#refract-classify) | One judgment call, such as whether an edit is a revert, made by rule or by a model you choose |
| [`refract mcp`](./apps/docs/src/content/docs/cli.md#refract-mcp) | Refract's tools, for an AI agent to use over MCP |

## Development and testing

```bash
git clone https://github.com/zz-plant/refract.git
cd refract
bun install
bun run ci
```

`bun run ci` runs every check GitHub runs on a pull request. While you work, `bun run check` does the same but runs only the tests your change can break, `bun run test:watch` keeps the suite running as you edit, and `bun run fix` rewrites formatting, the JSON Schema files, the API reference and the captured examples. For the apps, `bun run docs:dev` and `bun run ui:dev` start their dev servers.

The apps are workspaces with their own checks, run from their directories: `bun run lint`, `bun run test` and `bun run build` in `apps/docs` or `apps/ui`. The Python adapter uses Hatch and pytest in `clients/python`. CI runs them in `docs-site.yml`, `viewer.yml` and `python.yml`, separately from the engine gate.

| Package | Role |
|---------|------|
| `@refract-org/evidence-graph` | Types, schemas, identity and verification primitives |
| `@refract-org/ingestion` | MediaWiki access, pagination, retries, and authentication |
| `@refract-org/analyzers` | Deterministic revision comparisons and enrichment |
| `@refract-org/cli` | Commands and the local browser explorer |
| `@refract-org/mcp` | MCP tools, prompts and protocol helpers, plus the `refract-mcp` launcher; the main executable is `refract mcp` from the CLI |
| `@refract-org/persistence` | Local SQLite persistence (Node 22.5+ or Bun); optional dependency of the CLI for `--cache` |
| `@refract-org/eval` | Evaluation harness and independently sourced labels |

[Runnable examples](./examples/README.md) · [Benchmark corpus](./BENCHMARK.md) · [Repository map and related projects](./docs/repositories.md)

## License

AGPL-3.0. See [LICENSE](./LICENSE) and [LICENSING.md](./LICENSING.md).

If you modify this software and deploy it as a network service, you must release
your modifications.

**Commercial use:** NextConsensus offers commercial licenses for proprietary
integration without AGPL obligations. See [nextconsensus.com](https://nextconsensus.com) or [contact NextConsensus](https://nextconsensus.com/contact/).

## Community

- [Contributing](./CONTRIBUTING.md) — how to get started
- [Roadmap](./ROADMAP.md) — what is being worked on
- [Discussions](https://github.com/zz-plant/refract/discussions) — questions, ideas
- [Code of Conduct](./.github/CODE_OF_CONDUCT.md)
- [Security](./.github/SECURITY.md)
- [Changelog](./CHANGELOG.md)
- [Cite this software](./CITATION.cff)
