---
id: INFRA-07
status: done
priority: medium
dependencies: []
packages: []
layer: INFRA
effort: medium
---

# INFRA-07: Stop committing quoted page text every day

## What

Change the daily run in `observe.yml` so that what it commits to `observations/` holds no page text.

## Why

The run commits the events for Wikipedia's Bitcoin article each day, with the sentences before and after each edit. When a Wikipedia administrator later hides an edit, the text leaves Refract's own cache (#169). It stays in this repository's public history.

## Outcome

The run and `observations/` are removed. Nothing read them, and the This week page shows the same kind of record without committing any page text. What was committed stays in git history.

## Where to look

- `.github/workflows/observe.yml` and `observations/`
- `packages/analyzers/src/hidden-revisions.ts`
- The [This week page](https://zz-plant.github.io/refract/this-week/) of the docs site, which is rebuilt each day and commits nothing

## Steps

1. Decide what the daily record is for, and what it has to keep: revision IDs, event types, sections, dates and a hash of the text may be enough.
2. Write only that, or stop committing and keep the output as a workflow artifact that expires.
3. Say in the pull request what should happen to the files already committed. Rewriting history is a separate decision.

## Limits

- The workflow can write to the repository. Don't give it anything more.

## Done when

- [ ] A run commits no text from the page
- [ ] Someone reading `observations/` can still find each edit on Wikipedia
