# @refract-org/cli

`git log` for public knowledge. This package installs the `refract` command (aliases: `wikihistory` and `refract-mcp`, where `refract-mcp` runs `refract mcp`).

```bash
npx @refract-org/cli claim Pluto --text "ninth and smallest" --from 71593043 --to 71601937
```

This prints one sentence of Wikipedia's Pluto article from each of 43 revisions made on the day Pluto was reclassified. To install it and try an offline sample:

```bash
npm install -g @refract-org/cli
refract init
```

[Documentation](https://zz-plant.github.io/refract/) · [CLI reference](https://zz-plant.github.io/refract/cli/)

## Commands

| Command | Description |
|---------|-------------|
| `init` | Take a quick tour with a made-up page history, offline |
| `analyze <page>` | See everything that changed across a page's history |
| `review [page]` | See what changed since your last review |
| `claim <page> --text "<text>"` | Track a specific claim across revisions |
| `field <page> --param <name>` | Track a template parameter, such as an infobox field, across revisions |
| `linksearch <domain>` | List pages that link to a domain, one title per line, for `--pages-file` |
| `snapshot <page> --at <date>` | Show page state at or before a date |
| `drift <page>` | Show constitutional-drift signals over a page's revision history |
| `export <page> --format <format>` | Export analysis as json, csv, ndjson, parquet, sqlite, or html; `--pages-file` exports many pages as NDJSON |
| `verify <bundle>` | Check a verification bundle's events, manifest hash, Merkle root, and proofs |
| `delegation <page>` | Write STD-07 discrepancy records for another system to read |
| `visualize <page>` | Print the evidence graph as a Mermaid or DOT diagram |
| `explore <page>` | Open the local web explorer (localhost:8899) |
| `watch <page>` | Poll for new edits and print their events until stopped |
| `stream [page]` | Print live Wikimedia edits from EventStreams |
| `cron <pages-file>` | One-shot re-observation of a list of pages, for a scheduler to run; exits 1 when there are new events |
| `diff --wiki-a <url> --wiki-b <url> <topic>` | Cross-wiki comparison of a topic |
| `eval` | Run evaluation harness against benchmark pages |
| `classify <boundary>` | Make one judgment call, such as whether an edit is a revert, with the default rule or a model you choose |
| `mcp` | Start Model Context Protocol server (stdio, or Streamable HTTP with `--http <port>`); `refract-mcp` is an alias for this command |

### Options

- `--depth brief|detailed|forensic` — analysis depth
- `--cache` — cache revisions in local SQLite (needs Node.js 22.5+ or Bun; uses the published `@refract-org/persistence` optional dependency)
- `--from <revId>`, `--to <revId>` — scope to revision range
- `--pages-file <path>` — batch analyze multiple pages
- `--bundle` — export as evidence bundle with a SHA-256 hash of its contents (not signed)
- `--manifest` — export as replay manifest with Merkle tree of event hashes
- `--proof` — export as verification bundle with Merkle inclusion proofs; add `--sign-key <ed25519.pem>` to sign it, and check it with `refract verify` (`--public-key` to require your key)
- `--api <url>` — override MediaWiki API endpoint
- `--api-key <token>` — API key for private wiki auth
- `--interval <ms>` — poll interval for watch (default: 60000)
- `--progress text|ndjson` — print each step on stderr as it happens (revisions fetched, rate-limit waits, retries, cache hits, pages done)
- `--progress-file <path>` — append each step to a file as NDJSON
- `--receipt <path>` — write a run receipt: start and end time, how far the run got, why it stopped, API requests and retries; a directory gets one file per run

### Examples

```bash
refract analyze "COVID-19 pandemic" --depth detailed
refract claim "Theranos" --text "revolutionary blood testing"
refract export "Bitcoin" --format ndjson
refract export "Bitcoin" --bundle
refract export "Bitcoin" --manifest
refract diff --wiki-a https://starwars.fandom.com/api.php --wiki-b https://memory-alpha.fandom.com/api.php "energy weapons"
refract eval
```

[Refract](https://github.com/zz-plant/refract) · [npm](https://www.npmjs.com/package/@refract-org/cli)
