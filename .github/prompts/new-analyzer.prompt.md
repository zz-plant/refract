---
agent: agent
description: Add a deterministic analyzer to packages/analyzers
tools: ['search/codebase', 'read/file', 'edit/file']
---
Add an analyzer named `${input:name}`. Read `packages/analyzers/AGENTS.md` first.

An analyzer is a file in `packages/analyzers/src/`, not a package of its own. Follow
"An analyzer that emits event types Refract already has" in `docs/contributor-recipes.md`,
and "An event type" as well if it needs a new one.

The same revisions must always give the same output, with no model, network or files.

Finish with `bun run fix`, then `bun run ci`.
