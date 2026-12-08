---
id: MAINT-01
status: done
priority: medium
dependencies: []
packages: ["evidence-graph", "analyzers", "cli", "eval"]
layer: L1
effort: ongoing
---

# MAINT-01: Cross-repo compatibility audit

## What

Periodically verify that everything that consumes `@refract-org/*` still works
with the current package versions: stale event type references, outdated CLI
flag usage, schema drift, and versions on npm that differ from this tree.

## Why

As packages evolve, consumers can silently fall out of sync. Event type renames
(e.g., `claim_first_seen` → `sentence_first_seen`) create type errors that only
surface when someone runs `tsc --noEmit`, and a release that does not reach npm
leaves the docs pointing at a version nobody can install.

## Where the consumers are now

This item first named six repositories. Five of them are gone:

| Named here before | Now |
|---|---|
| refract-labs | No longer exists; removed from CI as nonexistent in 0.5.13 |
| refract-ui | `apps/ui`, checked by `viewer.yml` on every evidence-graph change |
| refract-py | `clients/python`, checked by `python.yml` against the CLI built from the same commit |
| refract-docs | `apps/docs`, checked by `docs-site.yml` |
| refract-demo-data | `demo-data/` |

The consumers outside this repository are NextConsensus and ism.wiki, listed in
`COMPATIBILITY.md` under External Consumer Versions.

## Implementation

1. Compare each package's version in this tree with what npm serves.
2. Read NextConsensus's and ism.wiki's `package.json` and lockfiles.
3. Run the root checks: `build`, `typecheck`, `lint`, `test`, `check:api`,
   `check:boundaries`, `check:release --pack` and `--registry`.
4. Build and test `apps/ui` and `apps/docs`; run `clients/python`'s tests against
   the CLI built from this tree.
5. Check that `apps/ui`'s `EVENT_TYPE_RECORD`, `apps/docs`' `schema.md` and
   `events.md`, and `demo-data/`'s JSONL files use only current `EventType` members.
6. Update `COMPATIBILITY.md`'s tables and its Last audit section.

## Invariants

- Do not add new dependencies
- Do not modify published package APIs
- Do not open changes in a consumer's repository from here; record what it needs

## Acceptance

- [x] Everything in this repository builds, typechecks and passes its tests
- [x] No stale event type references in `apps/ui`, `apps/docs`, `clients/python` or `demo-data/`
- [x] COMPATIBILITY.md is current
- [x] Any drift found is either fixed or documented as known

## Last run

2026-12-08, against `f07e1c1`: clean in this repository, and both external
consumers are on the newest versions npm serves. Two known drifts are
documented in `COMPATIBILITY.md`: CLI 0.12.1 and analyzers 0.9.1 are tagged but
not on npm, and npm's mcp 0.1.8 declares a different analyzers range from this
tree's. The audit is recurring; run it again after each release.
