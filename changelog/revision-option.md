### Fixed
- **A date is no longer read as a revision ID** (#144). `--from 2026-10-01` became revision 2026, so `claim`, `field`, `export` and `drift` read the page's oldest revisions without saying so. Every option that takes a revision ID now refuses anything else, and a date gets a pointer to `--since`. The MCP tools `analyze` and `review` do the same (`@refract-org/mcp` too).
- **`analyze` in `@refract-org/mcp` passes on the range it is given.** It dropped `from` and `to` when they came as strings, which is how the tool describes them, and passed the word `undefined` in their place.
