# analyzers — Agent Instructions

Functions that compare revisions and say what changed. The same input always gives the same output, byte for byte.

- **No model, network, files, clock or random numbers.** People run these in a Cloudflare Worker, so nothing reachable from `src/index.ts` may import `node:fs`, `node:child_process`, `bun:*` or the ingestion package. `src/__tests__/worker-imports.test.ts` checks the imports.
- **Say what changed, not whether it matters.** A rule with a threshold belongs here only if the event records the measurement.
- **Give results a fixed order.** Sort by something in the input, so the output doesn't depend on the order of a `Set` or of the revisions passed in.
- **Watch regular expressions on wikitext.** Pages run to two megabytes and hold any text. Avoid a pattern that can start over at each opening bracket, and time it on a long run of unclosed ones. The security scan on GitHub looks for these.
- **Editor names never leave.** Pass text from edit summaries and talk pages through `redactEditorIdentity`.
- **Document each export.** The API reference is built from the comments, and `bun run check:api` fails without one.

After a change, run `bun run fix` and read the diff in `docs/examples/`. It shows how real output changed. If you meant to make something faster, that diff should be empty.

Recipes: [an analyzer](../../docs/contributor-recipes.md#an-analyzer-that-emits-event-types-refract-already-has), [an event type](../../docs/contributor-recipes.md#an-event-type).
