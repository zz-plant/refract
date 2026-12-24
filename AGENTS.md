# Refract — Agent Instructions

Refract is an open-source deterministic observation engine for knowledge change.
It ingests Wikipedia/document histories, computes diffs, and emits structured
provenance events.

## Essential Commands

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

## Developer Commands

```bash
bun install --frozen-lockfile
bun run check      # while you work: every check, but only the tests your change can break
bun run fix        # rewrite formatting, the API reference and the captured examples
bun run ci         # before a pull request: every check GitHub runs
```

The pieces, when you want one:

```bash
bun run build      # compile the packages, clearing files whose source is gone
bun run typecheck  # build, then type-check tests/, scripts/ and each package's tests
bun run lint       # Biome: lint rules, formatting and import order
bun run test       # build, then every test
bun run vitest run packages/analyzers/src/__tests__/wording.test.ts   # one file
REFRACT_TEST_LIVE=1 bun run test   # also run the MediaWiki API contract tests
```

Tests import each package's source. The ones that start the CLI use `packages/cli/dist`, which
`vitest` rebuilds before it runs, so no test sees an old build.

`tests/cli-docs-contract.test.ts` fails when a command, flag, or MCP tool changes
without `apps/docs/src/content/docs/cli.md`, `packages/cli/README.md`, both MCP pages, the
MCP package README, or `.well-known/mcp/server-card.json` changing with it.

## Architecture

- **packages/evidence-graph**: Core types, schemas (no dependencies)
- **packages/ingestion**: MediaWiki API adapters
- **packages/analyzers**: Deterministic analyzers (sections, citations, templates, reverts, semantic enrichment)
- **packages/cli**: CLI tool (`refract` command)
- **packages/persistence**: SQLite storage (bun:sqlite)
- **packages/eval**: Evaluation harness
- **apps/docs**: Public documentation site (CC-BY-4.0), published to https://zz-plant.github.io/refract/ by `docs-deploy.yml`. Private workspace; `bun run lint|test|build` from its directory; CI is `docs-site.yml`.
- **apps/ui**: Browser-only file viewer. Private workspace that imports evidence-graph's event types as types only; CI is `viewer.yml`, which also runs on evidence-graph and `docs/examples` changes.

- **clients/python**: Python adapter over the CLI (Hatch, pytest, Python 3.10+). Not a workspace; CI is `python.yml`, which runs it against the CLI built from the same commit.

The root commands cover `packages/`, `scripts/` and `tests/`. They do not cover `apps/` or `clients/`, which have their own `AGENTS.md`.

## Semantic Enrichment (v0.5.0+)

Every event carries 6 deterministic enrichment fields:
- `editMagnitude` — minor/moderate/major
- `contentChange` — introduction/removal/expansion/compression/refinement/rewrite
- `keyTerms` — extracted significant terms
- `certaintyProfile` — counts of certainty/hedging markers
- `directionSignal` — strengthening/weakening/neutral
- `quantitativeFindings` — p-values, hazard ratios, n-values, CIs

## Repository Boundary

Refract is domain-neutral. Do NOT add:
- Healthcare-specific logic, drug names, FDA, clinical trials, payer language
- Domain-specific source weighting or materiality scoring
- Model interpretation or prediction
- Those belong in downstream applications like NextConsensus

See `docs/repository-boundary.md` and `docs/refract-and-nextconsensus.md`.

## MCP Server

Refract exposes 8 MCP tools: `analyze`, `claim`, `export`, `cron`, `classify`,
`get_statement_history`, `snapshot`, and `review`. `review` observes and saves a
report under an explicit `stateDir`; acknowledging it stays a CLI step for the
person who inspected it.
Start with `refract mcp`. Agents connect via stdio.
See `docs/mcp.md` for client configuration (Claude Desktop, Cline, etc.).

## When Using Refract in Code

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
