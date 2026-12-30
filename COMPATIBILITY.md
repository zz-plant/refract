# Package Compatibility Matrix

This document covers package versions and downstream consumers. For platforms, runtimes, input sources, output formats and tools, see the [platform compatibility page](./apps/docs/src/content/docs/compatibility.md) (published at https://zz-plant.github.io/refract/compatibility/).

When updating `@refract-org/*` packages, downstream consumers — the apps in this repository and the projects outside it — must be checked for compatibility. This document defines the dependency chain and what breaks where.

## Dependency Order

```
@refract-org/evidence-graph      (types, schemas, hashing — no deps)
    ├── @refract-org/ingestion   (MediaWiki client, stream client, XML dumps)
    ├── @refract-org/analyzers   (deterministic analyzers)
    ├── @refract-org/eval        (evaluation harness)
    ├── @refract-org/mcp         (MCP tool definitions and server — also needs ingestion, analyzers)
    └── @refract-org/cli         (the `refract` command — needs all of the above; eval optional)
            └── clients/python   (Python SDK — wraps the CLI)

@refract-org/persistence         (node:sqlite cache — optional dependency, loaded lazily by the CLI's --cache)
```

`bun run check:release` checks this order and the ranges along it: every internal
dependency names the sibling's version in this tree (`^x.y.z`), nothing published
depends on a private package, and a version already on npm carries the same source
as this tree. `publish.yml` publishes in the order the script prints. JSON Schema
files in `packages/evidence-graph/schemas/` are generated from
`scripts/json-schema.ts` and validated against the captured examples by
`bun run check:schema`.

## Version Matrix

| Package | In this tree | On npm (2026-12-27) | Downstream consumers |
|---|---|---|---|
| `@refract-org/evidence-graph` | 0.6.1 | 0.6.1 | every package; NextConsensus; ism.wiki; `apps/ui` (types only, from this tree) |
| `@refract-org/ingestion` | 0.10.2 | 0.10.2 | mcp, cli; NextConsensus; ism.wiki |
| `@refract-org/analyzers` | 0.11.2 | 0.11.1 | mcp, cli; NextConsensus; ism.wiki |
| `@refract-org/mcp` | 0.1.17 | 0.1.17 | cli |
| `@refract-org/eval` | 0.3.0 | 0.3.0 | cli (optional) |
| `@refract-org/cli` | 0.16.3 | 0.16.2 | `clients/python`, Docker image, operators; NextConsensus (run, not imported) |
| `@refract-org/persistence` | 0.1.2 | 0.1.2 | cli `--cache`; programmatic SQLite storage |

The npm column is what the registry served on 2026-12-30, after 0.16.2 was
published. 0.16.0 included the compatibility and performance work, the
`refract-mcp` launcher, and the Homebrew tap; 0.16.1 restores `npx @refract-org/cli`. The notes below cover the 0.12–0.14
history. 0.14.1 is 0.14.0 with one fix, in analyzers 0.10.3, for wikitext that
could take minutes to read; it was tagged on the branch `release-0.14.1` and
merged into main afterwards, so it has nothing else that main had by then. On
2026-12-16, `bunx @refract-org/cli@^0.14.0 --version` prints 0.14.0, and npm's
CLI 0.14.0 declares ingestion `^0.9.0`, mcp `^0.1.13` and analyzers `^0.10.2`.
0.14.0 adds run progress (`--progress`, `--progress-file`) and run receipts
(`--receipt`); ingestion 0.9.0 adds the run events they are built on.

0.12.1 was tagged on 2026-12-05 but never reached npm: its CLI asked for
`@refract-org/analyzers@^0.9.1` while analyzers was still 0.9.0, so
`bun install --frozen-lockfile` failed in `publish.yml`. #143 fixed the ranges,
and 0.12.2 published its changes. Until 0.12.2, npm's mcp 0.1.8 declared
`@refract-org/analyzers@^0.8.0`, so `refract mcp` installed from npm ran a second
copy of analyzers, 0.8.0; mcp 0.1.9 declares `^0.9.1`. `check:release --registry`
compares a published version's `src/` and not its manifest, so a range changed
without a version bump is not caught by it.

The 0.6.0 tag published
`evidence-graph`, `ingestion` and `analyzers` and then failed on `mcp`, so
CLI 0.6.0 never reached npm. The 0.6.1 tag published all six public packages.
On 2026-11-27, `npm install @refract-org/cli@0.9.1` into an empty directory
resolves the tree column, and `refract --version` prints 0.9.1. The CLI on npm
before 0.5.17 was 0.5.7,
which does not start: it declares `@refract-org/analyzers@^0.3.0` and imports code
that only analyzers 0.5.0 has.

## External Consumer Versions

| Repo/Dir | Depends On | Current Version | Update When |
|---|---|---|---|
| NextConsensus (`nextconsensus`, one repository; its app is at `apps/workbench`) | `@refract-org/analyzers@^0.9.0`, `@refract-org/evidence-graph@^0.5.9`, `@refract-org/ingestion@^0.7.1`, imported only through `tools/lib/wikipedia-provenance-adapter.mts` (`apps/workbench` also declares analyzers `^0.9.0`); scripts run `@refract-org/cli@^0.14.0` through `tools/lib/refract-cli.mjs` | 0.9.0 / 0.5.9 / 0.7.1 in its lockfile, CLI ^0.14.0 (2026-12-16) | any library release, and any CLI minor release its scripts should reach. Its daily job reads the CLI's run receipts (nextconsensus#811), so it needs CLI 0.14.0 or later. Its library ranges stop at analyzers 0.9.x and ingestion 0.7.x, so it is behind npm's analyzers 0.10.2 and ingestion 0.9.0 until those ranges change. See [docs/refract-and-nextconsensus.md](./docs/refract-and-nextconsensus.md) |
| ism.wiki (`ism-wiki`) | `@refract-org/analyzers@0.10.2`, `@refract-org/evidence-graph@0.5.9`, `@refract-org/ingestion@0.9.0`, pinned exactly and imported across `src/` | 0.10.2 / 0.5.9 / 0.9.0 (2026-12-16) | any library release. It reads ingestion's run events for its own run receipts (ism-wiki#245), so it needs ingestion 0.9.0 or later |
| `demo-data/` (monorepo) | JSONL format matching evidence-graph types | — | EvidenceEvent schema change |
| `apps/ui` (monorepo) | `EventType` and `EvidenceEvent` imported from `packages/evidence-graph` as types only | this tree | checked on every evidence-graph change by `viewer.yml` |
| `clients/python` (monorepo) | Wraps `@refract-org/cli` via subprocess | this tree | checked on every CLI, schema or `docs/examples` change by `python.yml` |
| `apps/docs` (monorepo) | References CLI examples and schema | — | CLI flag changes or schema version bumps |

## What Breaks When

### evidence-graph EventType changes

**If you add a new event type:**
- `apps/ui`: the build fails until the type is added to `EVENT_TYPE_RECORD` in `src/types.ts`
- `apps/docs`: update schema.md and events.md
- `clients/python`: no change (dataclasses are generic)
- `demo-data/`: update JSONL files if they should include the new type

**If you rename an event type:**
- BREAKING for all consumers. Create a migration guide.
- `apps/ui`: the build fails until `EVENT_TYPE_RECORD` and any CSS keyed to the old name are updated
- `apps/docs` schema reference must be updated

### CLI flag changes

- `clients/python` `_run()` calls the CLI with flags; `tests/test_engine_contract.py` fails when one it passes is renamed
- `apps/docs` CLI reference page must be updated

### AnalyzerConfig changes

- `AnalyzerConfig` is exported from evidence-graph and used by CLI + eval
- New config fields are backward-compatible (optional)
- Renamed/removed config fields are breaking

## Schema Version Negotiation

See [SCHEMA_VERSIONING.md](./SCHEMA_VERSIONING.md) for the full policy on breaking vs. non-breaking changes.

As documented in `schema.md`:

| refract CLI | `@refract-org/evidence-graph` | `EVENT_SCHEMA_VERSION` |
|---|---|---|
| 0.12.0–0.14.1 (0.12.1 never on npm) | 0.5.9 | `"0.5.0"` |
| 0.11.1 | 0.5.8 | `"0.5.0"` |
| 0.10.0–0.11.0 | 0.5.7 | `"0.5.0"` |
| 0.8.0–0.9.1 | 0.5.6 | `"0.5.0"` |
| 0.7.0 | 0.5.5 | `"0.5.0"` |
| 0.6.1–0.6.2 | 0.5.4 | `"0.5.0"` |
| 0.6.0 | 0.5.3 | `"0.5.0"` |
| 0.5.17 | 0.5.2 | `"0.5.0"` |
| 0.5.15–0.5.16 | 0.5.1 | `"0.5.0"` |
| 0.5.0–0.5.7 | 0.4.x–0.5.0 | `"0.4.0"` |
| 0.4.x | 0.3.x | `"0.3.0"` |
| 0.3.x | 0.2.x | `"0.2.0"` |

Consumers SHOULD accept events with the same minor schema version and MAY accept across minor versions if they handle unknown EventType members gracefully.

## Last audit

The cross-repo audit ([MAINT-01](./.github/workqueue/MAINT-01.md)) last ran on
2026-12-08, against `f07e1c1`. The sibling repositories it once named now live
in this repository or no longer exist, so it covers `apps/ui`, `apps/docs`,
`clients/python` and `demo-data/` here, and the two external consumers above.

- `bun run build`, `typecheck`, `lint`, `test` (980 passed, 16 skipped, among
  them the live MediaWiki API contract tests), `check:api`, `check:boundaries`,
  and `check:release --pack` and `--registry` pass.
- `apps/ui` builds and its 62 tests pass; its `EVENT_TYPE_RECORD` lists all 26
  `EventType` members.
- `apps/docs` builds (59 pages) and its 131 tests pass; `schema.md` and
  `events.md` name all 26 `EventType` members.
- `clients/python`: 35 tests pass, 1 skipped, against the CLI built from this tree.
- `demo-data/`: all 157 typed events in its 16 JSONL files use a current
  `EventType`. 15 of them open with a `#` comment line, which its `AGENTS.md` allows.
- NextConsensus and ism.wiki depend on the newest library versions npm serves.

The audit found CLI 0.12.1 and analyzers 0.9.1 missing from npm, and npm's mcp
0.1.8 declaring an older analyzers range than this tree's. 0.12.2 (#147),
published the same day, fixed both.

To run it again: compare the version matrix with `npm view @refract-org/<name> version`,
read the two consumers' `package.json` and lockfiles, run the checks listed here,
and update the tables and this section with the date.
