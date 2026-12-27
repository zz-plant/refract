### Added
- **MCP Streamable HTTP and protocol negotiation** (`refract mcp --http <port>`). Remote clients can POST JSON-RPC to `/mcp`, with optional bearer-token auth (`REFRACT_MCP_TOKEN`), protected-resource metadata for OAuth gateways, protocol versions 2024-11-05 through 2025-11-25, JSON Schema resources and two prompts.
- **Published JSON Schema files** in `@refract-org/evidence-graph/schemas/` for events, bundles, manifests, run receipts and review reports, also served as MCP resources.
- **`@refract-org/persistence` is published** and installed as an optional CLI dependency, so `--cache` works from npm and standalone binaries on Node.js 22.5+ or Bun. `refract export --format sqlite` writes a single-file events database.
- **Standalone install scripts** for macOS/Linux (`scripts/install.sh`) and Windows (`scripts/install.ps1`), plus native-runner smoke tests for every release binary.
- **Python SDK:** `AsyncRefract`, `REFRACT_BINARY` and standalone-binary support, PyPI publishing on release tags, and a macOS/Windows CI matrix.
- **`--no-account-classes`** (or `REFRACT_ACCOUNT_CLASSES=off`) skips the `list=users` lookup that adds account classes and ages to events.

### Changed
- **Full-history `analyze --json` and `export --format ndjson` stream** lightweight revision metadata first and then wikitext pair by pair, preserving event order and attribution while holding only one revision pair's text at a time.
- **Faster analysis:** section extraction skips byte-offset encoding when the diffs do not read offsets, template and file-link scans jump directly between delimiters, citation anchors reuse stripped prose and cached normalizations, and certainty profiles use one combined regex pass with per-run caching.
- **Faster network runs:** visibility, move, protection, talk and account-class requests start together; account-class batches run concurrently; request spacing drops from 100 ms to 25 ms while keeping Wikimedia's rate and concurrency limits.
- **Faster CLI startup:** command handlers load on demand, so `--version`, `--help` and `init` no longer import analyzers, ingestion, MCP or visualization modules.
- **Windows is supported** in the compatibility documentation, matching the Windows binary and CI suite.
- **Viewer:** selecting an event updates only its row instead of rebuilding the timeline DOM, and search input is debounced.

### Fixed
- **Section extraction slices non-ASCII wikitext by character offsets** while still reporting UTF-8 byte offsets.
- **Standalone binaries are smoke-tested on every target**, and optional macOS notarization and Windows Authenticode signing run when signing secrets are configured.
