---
id: INFRA-06
status: proposed
priority: low
dependencies: []
packages: []
layer: INFRA
effort: small
---

# INFRA-06: Use one Bun version for the checks and the Docker image

## What

Run the checks on the Bun version the Docker image ships, and update both together.

## Why

The workflows and `mise.toml` pin Bun 1.3.14. The `Dockerfile` uses 1.4.4, and Dependabot has a pull request (#125) to move it to 1.4.5. The tests never run on the version in the image that people pull.

## Where to look

- `Dockerfile`, `mise.toml` and `bun-version` in `.github/workflows/`
- The Bun version test in `tests/monorepo-contract.test.ts`
- `.github/dependabot.yml`

## Steps

1. Run `bun run ci` on the version you pick, and fix what breaks.
2. Set it in the `Dockerfile`, `mise.toml` and every workflow.
3. Add the `Dockerfile` to the version test, so a pull request that moves only one of them fails.

## Limits

- `publish.yml` uses this version too. Read what it does before changing it, and don't publish to test it.

## Done when

- [ ] One version everywhere, and the test covers the `Dockerfile`
- [ ] `bun run ci` passes, and the Docker image builds and prints its version
