---
id: INFRA-05
status: proposed
priority: medium
dependencies: []
packages: ["evidence-graph"]
layer: INFRA
effort: small
---

# INFRA-05: Catch a missing event type in `bun run ci`

## What

Type-check `apps/ui` as part of `bun run typecheck`.

## Why

When someone adds an event type, the viewer's list in `apps/ui/src/types.ts` needs it too. Only the viewer's build notices, and `bun run ci` doesn't run it. The pull request fails on GitHub after passing locally.

## Where to look

- The `typecheck` script in `package.json`
- `EVENT_TYPE_RECORD` in `apps/ui/src/types.ts`
- `.github/workflows/viewer.yml`

## Steps

1. Add `tsc --noEmit -p apps/ui` to `typecheck`. It takes about a second.
2. Check that it works in a new clone.

## Limits

- Leave the viewer's own workflow as it is. It also builds and tests the app.

## Done when

- [ ] Adding a made-up event type makes `bun run ci` fail and name `apps/ui/src/types.ts`
- [ ] `bun run ci` passes without it
