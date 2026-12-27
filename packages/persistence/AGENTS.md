# persistence — Agent Instructions

The SQLite store behind `--cache`: revisions, claims, events and checkpoints. Published as `@refract-org/persistence`; optional dependency of the CLI.

- **It runs on `node:sqlite`**, so Node.js 22.5+ and Bun 1.5+ both work without a native module. Node 20 lacks `node:sqlite`; the CLI checks the runtime before importing this package. Vitest can run the tests directly, and the integration tests spawn `bun --eval` to import `dist/`, which `vitest` builds first.
- **People have databases from older versions.** Add tables and columns, and give a new column a default. Don't rename or drop one.
- **Hidden text has to be removable.** Anything that stores page text needs a way to clear it when a wiki hides the revision, as `packages/cli/src/commands/recheck-stored.ts` does.
- **The CLI has to work without this package.** Import it only when `--cache` asks for it, and keep it an optional dependency.
- **`node:sqlite` emits an experimental warning on Node 22.** The CLI hides just that line while importing the package; don't suppress unrelated warnings.
