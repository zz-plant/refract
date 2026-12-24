# persistence — Agent Instructions

The SQLite store behind `--cache`: revisions, claims, events and checkpoints. It isn't published to npm.

- **It runs only on Bun**, because it uses `bun:sqlite`. Vitest runs on Node, so each test starts a `bun --eval` process that imports `dist/`, which `vitest` builds first.
- **People have databases from older versions.** Add tables and columns, and give a new column a default. Don't rename or drop one.
- **Hidden text has to be removable.** Anything that stores page text needs a way to clear it when a wiki hides the revision, as `packages/cli/src/commands/recheck-stored.ts` does.
- **The CLI has to work without this package.** Import it only when `--cache` asks for it.
