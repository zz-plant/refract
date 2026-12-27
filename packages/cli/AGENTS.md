# cli — Agent Instructions

The `refract` command. `src/program/` defines the commands and their flags, a file per group, and `src/commands/` does the work. `src/index.ts` holds the flags every command takes and puts the groups in the order `--help` shows.

- **Data goes to stdout, and everything else to stderr.** People pipe `--json` and `--format ndjson` into other programs, so a progress line or a warning on stdout breaks them.
- **JSON keys, event names, flags and exit codes are a contract.** Change the wording people read when it helps them, and leave the rest. Notes that appear in JSON keep their wording there, and `src/plain-notes.ts` rewords them for printing.
- **Exit codes mean something.** `cron` exits 1 when there are new events. `review` exits 2 when a page is incomplete or could not be read, and so do `claim` and `field` with `--pages-file`. Once a command has printed anything, set `process.exitCode` and return, because `process.exit` can cut the output short.
- **Output that quotes a page credits it.** Use `src/attribution.ts`.
- **`--cache` needs Node.js 22.5+ or Bun** because it loads `@refract-org/persistence`, which uses `node:sqlite`. It is an optional dependency, imported lazily; everything else has to run on Node 20 from npm.
- **MCP has two transports:** stdio and Streamable HTTP (`mcp --http <port>`), sharing `dispatchMcpRequest` in `commands/mcp.ts`. HTTP is stateless and never advertises sampling; keep tool output on stdout and logs on stderr.
- **Don't edit `src/version.ts`.** The release script does.

In tests, call a command's function with the network faked by `tests/support/fake-mediawiki.ts`. Starting the built CLI takes much longer, so keep it for tests about the process itself.

Recipes: [a flag](../../docs/contributor-recipes.md#a-flag-on-an-existing-command), [a command](../../docs/contributor-recipes.md#a-command).
