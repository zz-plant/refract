# Refract Documentation

Refract is a git log for public knowledge. See how a page's text and citations changed,
with links to the revisions so you can check for yourself.

Refract exists to give public knowledge a shared, reproducible record of change: an open
observation layer between revision histories and the people and systems that depend on them.
It does not decide what a change means; downstream applications do. See
[Why Refract?](https://zz-plant.github.io/refract/why-refract/) for the problem, the
ecosystem fit and the boundary.

The [documentation site](https://zz-plant.github.io/refract/) has the CLI reference,
tutorials, and integration guides. This directory holds the guides maintained with the engine.

## Getting Started

- [Review changes to wiki pages you rely on](./review.md) — watchlists, saved baselines, coverage, and explicit acknowledgment

- [Install](../README.md#install) — first commands to try
- [Offline walkthrough](./recipes.md#try-the-offline-walkthrough) — a reworded sentence, a removed reference, and text that came back
- [History range and output guide](./usage.md) — what gets fetched and where results appear
- [Which command keeps checking a source](./usage.md#which-command-keeps-checking-a-source) — `review`, `cron`, `watch`, or `stream`
- [How it works](../README.md#how-it-works) — the short version
- [Claim-State Timelines](./concepts/claim-state-timelines.md) — observed transitions, identity, matching, and coverage limits

## Reference

- [Event Model](./events.md) — event types, enrichment fields, schema
- [Naming Conventions](./naming.md) — type names, file patterns, terminology
- [Architecture](../ARCHITECTURE.md) — two-knowledge-split, layers, data flow
- [Replay and Verification](../ARCHITECTURE.md#replay-and-verification) — bundle consistency and independent reconstruction
- [Repository Boundary](./repository-boundary.md) — what belongs in refract vs. downstream

## Guides

- [Bitcoin walkthrough](./example-output.md) — two captured observations with source revision links
- [Recipes](./recipes.md) — common workflows and patterns
- [Data and library integrations](./integrations.md) — adapters, event queries, and review feeds
- [MCP Server](./mcp.md) — using Refract as an MCP tool provider
- [Security](./security.md) — reporting vulnerabilities

## For Contributors

- [Contributing](../CONTRIBUTING.md) — how to get started
- [Roadmap](../ROADMAP.md) — planned work and priorities
- [Repository map and consolidation proposal](./repositories.md) — ownership, shared contracts, and staged migration
- [Refract vs. NextConsensus](./refract-and-nextconsensus.md) — how the two relate
- [Refract vs. ism.wiki](./refract-and-ism-wiki.md) — how a public editorial consumer builds on Refract
