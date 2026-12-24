---
id: CLI-02
status: proposed
priority: medium
dependencies: ["pull request 144"]
packages: ["cli"]
layer: CLI
effort: small
---

# CLI-02: Split the CLI's command list

## What

Break `packages/cli/src/index.ts`, which has about 1,100 lines, into one file per group of commands.

## Why

Every new flag and command edits this file, so two pull requests that add one are likely to conflict. #144 conflicts with main there now.

## Where to look

- `packages/cli/src/index.ts`
- `packages/cli/src/__tests__/`, for tests that start the CLI
- #177, which split two other files the same way

## Steps

1. Wait until pull request 144 is merged or closed, because it edits this file.
2. Move commands into files that each take `program` and register their own. Keep `program` exported from `index.ts`.
3. Move code without changing it.

## Limits

- Help text, flags, exit codes and output stay the same.

## Done when

- [ ] `--help` prints the same text for the program and for every command
- [ ] `bun run fix` changes nothing
- [ ] `bun run ci` passes
