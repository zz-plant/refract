### Added
- **The docs site publishes an RSS changelog feed, `robots.txt`, `.well-known/security.txt` and the MCP server card.** The feed is linked from every page's head; the server card is kept in sync with the repository copy by `bun run fix`.
- **The Python SDK ships a `py.typed` marker and is linted, type-checked and tested with coverage** across Python 3.10, 3.12, 3.13 and 3.14.
### Changed
- **Published npm packages declare `exports`, `sideEffects` and `engines`**, and the root manifest pins `packageManager`.
- **The `Publish Packages` guard no longer fails when a release tag points at a release-branch commit that main later squashed**, so an already-released version skips cleanly.
