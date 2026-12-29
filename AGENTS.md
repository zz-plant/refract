# Refract — Agent Instructions

Refract is an open-source deterministic observation engine for knowledge change.
It ingests Wikipedia/document histories, computes diffs, and emits structured
provenance events.

This file is for changing Refract. To use it from another project, start at
[Using Refract](#using-refract).

## Setup and checks

```bash
bun install --frozen-lockfile
bun run check      # while you work: every check, but only the tests your change can break
bun run fix        # rewrite what a script can: formatting, the API reference, flag and tool lists, captured examples
bun run ci         # before a pull request: every check GitHub runs
```

`mise.toml` has the Bun version GitHub uses. When a check says a page or an example is stale, run
`bun run fix` and read the diff instead of editing the file by hand.

A change that people who use Refract would notice needs a file in `changelog/`; its README shows the
form. Don't edit `CHANGELOG.md`, which the release writes.

The pieces, when you want one:

```bash
bun run build      # compile the packages, clearing files whose source is gone
bun run typecheck  # build, then type-check tests/, scripts/ and each package's tests
bun run lint       # Biome: lint rules, formatting and import order
bun run test       # build, then every test
bun run test:coverage # tests with coverage thresholds
bun run audit      # dependency advisories at high or critical
bun run lint:md    # Markdown structure checks
bun run check:unused # unused dependencies and binaries (knip)
bun run vitest run packages/analyzers/src/__tests__/wording.test.ts   # one file
```

The root commands cover `packages/`, `scripts/` and `tests/`. They do not cover `apps/` or
`clients/`, which have their own `AGENTS.md`.

## Tests and the network

- **Tests run offline.** `tests/support/fake-mediawiki.ts` answers the MediaWiki API for a test about
  Refract's own code. Add to it when a test needs a reply it doesn't give yet.
- **A few tests need the real Wikipedia.** They check that the client still reads what Wikipedia
  sends, which a made-up reply can't show. `describeLive` in `tests/support/live.ts` skips them unless
  `REFRACT_TEST_LIVE=1` is set, and every run says whether they ran.
- **Skipped is not passed.** Before you trust a change to how `packages/ingestion` reads a reply, run
  `REFRACT_TEST_LIVE=1 bun run test` somewhere that can reach Wikipedia, or check a run of
  `.github/workflows/api-contract.yml`. If you couldn't do either, say so in the pull request.
- **Don't make a live test offline to get it to pass.** A live test that fails because the network is
  blocked says nothing about the code.
- **Tests import each package's source.** The ones that start the CLI as a program use
  `packages/cli/dist`, which `vitest` rebuilds before it runs, so no test sees an old build.

## Where things are

Each package has an `AGENTS.md` with its own rules. Read it before you change the package.

- **packages/evidence-graph**: Core types, schemas (no dependencies)
- **packages/ingestion**: MediaWiki API adapters
- **packages/analyzers**: Deterministic analyzers (sections, citations, templates, reverts, semantic enrichment)
- **packages/cli**: CLI tool (`refract` command)
- **packages/mcp**: MCP tool definitions and server
- **packages/persistence**: SQLite storage (node:sqlite; Node 22.5+ or Bun). Published; optional dependency of the CLI for `--cache`
- **packages/eval**: Evaluation harness
- **apps/docs**: Public documentation site (CC-BY-4.0), published to https://zz-plant.github.io/refract/ by `docs-deploy.yml`. Private workspace; `bun run lint|test|build` from its directory; CI is `docs-site.yml`.
- **apps/ui**: Browser-only file viewer. Private workspace that imports evidence-graph's event types as types only; CI is `viewer.yml`, which also runs on evidence-graph and `docs/examples` changes.
- **clients/python**: Python adapter over the CLI (Hatch, pytest, Python 3.10+). Not a workspace; CI is `python.yml`, which runs it against the CLI built from the same commit.

Other places to know:

- `docs/contributor-recipes.md`: every file to change for a new event type, flag, command, MCP tool or analyzer
- `apps/docs/src/content/docs/compatibility.md`: platform, runtime, format and tool compatibility (linked from Install); `COMPATIBILITY.md` is the package version matrix
- `repo-map.json`: machine-readable entrypoints, packages, workflows, commands and invariants
- `docs/runbooks/release-and-rollback.md`: rollback, stale-cache and game-day checklist
- `docs/runbooks/mcp-directories.md`: what each MCP directory asks for, and the text to use
- `docs/examples/`: output captured from the code, rewritten by `bun run fix`
- `CONTRIBUTING.md`: commits, pull requests, releases and deprecation
- `.github/workqueue/`: scoped pieces of work, each with its status at the top of its file

## Repository Boundary

Refract is domain-neutral. Do NOT add:
- Healthcare-specific logic, drug names, FDA, clinical trials, payer language
- Domain-specific source weighting or materiality scoring
- Model interpretation or prediction
- Those belong in downstream applications like NextConsensus

See `docs/repository-boundary.md` and `docs/refract-and-nextconsensus.md`.

## Architectural Doctrine

Refract is **deterministic infrastructure**, not an agentic reasoning system.

What Refract does (deterministic, byte-reproducible):
- Ingest revision histories
- Normalize sources into a common document model
- Compute structural and semantic diffs
- Classify changes via deterministic analyzers
- Emit structured provenance events
- Build timelines and export data

What Refract does NOT do (belongs in downstream applications):
- Run autonomous agents or planners
- Make domain-specific judgments
- Score materiality or clinical significance
- Forecast claim-state transitions
- Synthesize recommendations

The value is not "AI reasoning." The value is **deterministic knowledge-history
infrastructure** — giving machines memory of how knowledge changed.

## Using Refract

```bash
# Analyze any Wikipedia page
refract analyze "PageTitle" --depth brief

# Review sources since the last acknowledged report
refract review --pages-file pages.txt

# Track a specific claim across revisions
refract claim "PageTitle" --text "exact claim text"

# Export as NDJSON for downstream consumption
refract export "PageTitle" --format ndjson > events.ndjson

# Watch for new edits (60s polling)
refract watch "PageTitle"

# Start MCP server for agent tool access
refract mcp

# Guided onboarding (show a new user what Refract does)
refract init
```

### MCP Server

Refract exposes 8 MCP tools: `analyze`, `claim`, `export`, `cron`, `classify`,
`get_statement_history`, `snapshot`, and `review`. `review` observes and saves a
report under an explicit `stateDir`; acknowledging it stays a CLI step for the
person who inspected it.
Start with `refract mcp`. Agents connect via stdio.
See `docs/mcp.md` for client configuration (Claude Desktop, Cline, etc.).

### Semantic Enrichment (v0.5.0+)

Every event carries 6 deterministic enrichment fields:
- `editMagnitude` — minor/moderate/major
- `contentChange` — introduction/removal/expansion/compression/refinement/rewrite
- `keyTerms` — extracted significant terms
- `certaintyProfile` — counts of certainty/hedging markers
- `directionSignal` — strengthening/weakening/neutral
- `quantitativeFindings` — p-values, hazard ratios, n-values, CIs

### When Using Refract in Code

Use a **single adapter file** as the import boundary between Refract and your
codebase. Re-export only what you need; no other file imports from
`@refract-org/*` directly. This isolates version upgrades to one file.

```typescript
// adapter.ts — single import boundary
import { MediaWikiClient } from "@refract-org/ingestion";
import type { EvidenceEvent, Revision } from "@refract-org/evidence-graph";
import {
  sectionDiffer,
  citationTracker,
  computeCertaintyProfile,
  computeDirectionSignal,
  extractQuantitativeFindings,
} from "@refract-org/analyzers";

export type { EvidenceEvent, Revision };
export { MediaWikiClient, sectionDiffer, citationTracker };
export { computeCertaintyProfile, computeDirectionSignal, extractQuantitativeFindings };
```

Consumers import from your adapter, never from `@refract-org/*` directly.
