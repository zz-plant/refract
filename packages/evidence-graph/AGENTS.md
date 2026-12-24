# evidence-graph — Agent Instructions

The types every other package shares, and the hashes that identify events. Everything depends on this package, and it depends on nothing.

- **No runtime dependencies**, and nothing that reads the network, files or the clock.
- **`createEventIdentity` can't change.** People store event IDs and compare them between versions, so a different ID for the same event is a breaking change. If `bun run fix` changes an `eventId` in `docs/examples/`, the code is wrong, not the example.
- **New fields on `EvidenceEvent` are optional**, and stay outside the hash. The README lists what the hash covers.
- **Adding an event type** means changes well outside this package. [The recipe](../../docs/contributor-recipes.md#an-event-type) lists them.
- **`EVENT_SCHEMA_VERSION`** follows [SCHEMA_VERSIONING.md](../../SCHEMA_VERSIONING.md).

`apps/ui` imports these types, so after a change to one, run `bun run build` in `apps/ui` too.
