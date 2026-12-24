---
applyTo: "**/*.test.ts"
description: "Vitest test conventions for refract"
---
# Test conventions

Use `describe`/`it`/`expect` from vitest (global injection is on but explicit imports are used).

Test files live at `src/__tests__/*.test.ts` within each package. They are left out of the build, and `bun run typecheck` checks them through `tsconfig.tests.json`.

## Running tests
- What your change can break: `bun run check`
- All: `bun run test`
- Single file: `bun run vitest run packages/evidence-graph/src/__tests__/hash-identity.test.ts`

## Timeouts
- Default: 30s (from vitest.config.ts)
- Integration tests hitting live Wikipedia API: set `{ timeout: 60000 }` or higher per-test
- Unit tests: rely on default

## Integration testing
- `@refract-org/*` resolves to each package's source in tests, so a test never sees an old build.
- A test of a package that does not depend on the other one imports it by path:
  ```ts
  const { sectionDiffer } = await import("../../../analyzers/src/index.js");
  ```
- Only a test that starts a program uses `dist/`, such as `packages/cli/dist/src/cli.js`. `vitest` builds it first.
- Source code must never import from `dist/`.

## Mocking
- Prefer `vi.fn()` for function mocks.
- Keep test files self-contained; do not create shared test utilities unless multiple test files use the same mock fixture.
