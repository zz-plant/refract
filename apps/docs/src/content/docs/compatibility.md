---
title: "Compatibility"
description: "Refract runs on macOS, Linux and Windows through Node.js, Bun, standalone binaries, Docker and Python, and reads any MediaWiki wiki or versioned documents."
---

Refract runs on macOS, Linux and Windows through Node.js, Bun, standalone binaries, Docker and Python, and reads any MediaWiki wiki or versioned documents.

This page covers platforms, runtimes, formats and tools. For package versions and downstream consumers, see the [package version matrix](https://github.com/zz-plant/refract/blob/main/COMPATIBILITY.md).

## Platforms and runtimes

| Surface | Supported | Tested in CI |
|---|---|---|
| CLI from npm or Bun | Node.js 20+ or Bun 1.5+ | Node 20, 22, 24 for offline commands; full suite under Bun on Linux, macOS and Windows |
| `--cache` (SQLite) | Node.js 22.5+ (`node:sqlite`) or Bun 1.5+ | Node 22 and 24 smoke test; Bun full suite |
| Standalone binary | macOS arm64/x64, Linux x64/arm64, Windows x64 | Built and smoke-tested on each native runner before upload |
| Docker image | Linux amd64, arm64 | Multi-arch build, Trivy scan, SBOM, provenance, cosign signature |
| Python SDK | Python 3.10–3.14, Linux/macOS/Windows | Linux on 3.10, 3.12, 3.13, 3.14; macOS and Windows on 3.12 |
| Browser viewer | Current Chrome, Safari, Firefox, Edge | Chromium and WebKit (including iPhone) end-to-end tests |

The standalone binaries are self-contained and need no Node.js install. Each release attaches `SHA256SUMS` and build provenance; macOS notarization and Windows Authenticode signing run when the repository's signing secrets are configured. If they are not configured, Gatekeeper or SmartScreen may warn on first launch. See [Install](install.md) for download commands.

`--cache` is optional and now works from npm: `@refract-org/persistence` is published and installed as an optional dependency of the CLI. Node 20 can run every other command but has no built-in SQLite; use Node 22.5+ or Bun when passing `--cache`.

## Inputs

| Source | Notes |
|---|---|
| MediaWiki API (`--api`) | Any MediaWiki wiki. Wikipedia, Fandom, Arch Wiki, NixOS Wiki and Wikidata are exercised by the live API contract workflow |
| XML dumps (`--dump`) | MediaWiki export XML |
| Wayback Machine (`--wayback`) | Archived copies of a web page |
| Git (`--git`) | Commits that changed a file |
| Dated copies (`--snapshots`) | HTML, Markdown, plain text and wikitext files named by date |
| Library `Revision[]` | Pass your own revision objects to the analyzers |

Not supported: PDF, DOCX, Confluence, Notion or Google Docs revision histories, and interactive login flows (browser OAuth, cookies, bot passwords or 2FA prompts). For private wikis, the CLI accepts bearer tokens, basic auth, gateway headers and OAuth 2 client credentials.

## Outputs and formats

| Format | Where |
|---|---|
| JSON, NDJSON, CSV, HTML, Parquet | `refract export --format ...` |
| SQLite (`events` table with JSON payload and FTS5) | `refract export --format sqlite` (Node.js 22.5+ or Bun) |
| Evidence bundle v1 (`refract-evidence-bundle/v1`) | `refract export --bundle` |
| Replay manifest v1 (`refract-replay-manifest/v1`) | `refract export --manifest` |
| Verification bundle v1 (`refract-verification-bundle/v1`) | `refract export --proof`, checked by `refract verify` |
| Run receipt v1 (`refract-run-receipt/v1`) | `--receipt` |
| Review report v1 (`refract-review/v1`) | `refract review` saved reports |
| JSON Schema (draft 2020-12) | `@refract-org/evidence-graph/schemas/*.json`, also served as MCP resources |

The browser viewer opens NDJSON, JSONL, JSON arrays, evidence bundles and verification bundles, and shows which integrity value the file carries. There is no RDF, PROV-O or JSON-LD export; query NDJSON with DuckDB, use `refract export --format sqlite`, or use `@refract-org/persistence` directly.

## Tools and integrations

- **MCP:** `refract mcp` serves stdio JSON-RPC; `refract mcp --http <port>` serves stateless Streamable HTTP at `/mcp`. Protocol versions 2024-11-05 through 2025-11-25 are negotiated. It exposes tools, JSON Schema resources and two prompts. `REFRACT_MCP_TOKEN` gates HTTP requests with a bearer token, and `/.well-known/oauth-protected-resource` advertises the resource metadata for an OAuth gateway. Sampling is available on stdio only.
- **Python:** `refract-py` has synchronous (`Refract`) and asynchronous (`AsyncRefract`) clients, can use a standalone binary through `REFRACT_BINARY`, and is set up to publish to PyPI on release tags once the trusted publisher is registered. Until then, install from git (`pip install "git+https://github.com/zz-plant/refract.git#subdirectory=clients/python"`).
- **JavaScript/TypeScript:** `@refract-org/evidence-graph`, `ingestion`, `analyzers`, `mcp`, `eval`, `cli` and `persistence` on npm.
- **Data tools:** DuckDB and pandas read NDJSON or flattened CSV directly; Parquet export is available through the CLI.
- **Install channels:** npm, Bun, Homebrew (`brew install zz-plant/tap/refract` on macOS/Linux), standalone binaries, Docker, and the `scripts/install.sh` (macOS/Linux) and `scripts/install.ps1` (Windows) download scripts. Winget and apt/rpm packages are not published yet.

## Package version matrix

[COMPATIBILITY.md](https://github.com/zz-plant/refract/blob/main/COMPATIBILITY.md) lists which `@refract-org/*` versions are on npm, which downstream projects depend on them, and what breaks when event types, CLI flags or configuration fields change. Event schema versioning follows [SCHEMA_VERSIONING.md](https://github.com/zz-plant/refract/blob/main/SCHEMA_VERSIONING.md).
