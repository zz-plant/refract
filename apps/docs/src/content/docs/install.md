---
title: "Installation"
description: "Install Refract with npm, Bun, a standalone binary, Docker or Python, on macOS, Linux or Windows."
---

Install Refract with npm, Bun, a standalone binary, Docker or Python, on macOS, Linux or Windows.

## System requirements

- **Node.js** 20+ or **Bun** 1.5+
- **macOS**, **Linux** or **Windows** (x64; macOS and Linux also arm64)
- **`--cache` only:** Node.js 22.5+ (for `node:sqlite`) or Bun. Every other command runs on Node.js 20. The cache stores revisions in SQLite under `~/.wikihistory/refract.db`.

See [Compatibility](compatibility.md) for the full platform, format and tool matrix.

## Without installing

Run it straight from npm:

```bash
npx @refract-org/cli analyze "Earth" --depth brief --json
```

`--json` prints one event per line and exits. Without it, `analyze` in an interactive terminal opens the local browser explorer and keeps its server running; add `--json` when another program reads the output.

Or, if you have Bun:

```bash
bunx @refract-org/cli analyze "Earth" --depth brief --json
```

## Standalone binary

Each [GitHub release](https://github.com/zz-plant/refract/releases) attaches self-contained binaries for macOS (Apple Silicon and Intel), Linux (x64 and arm64) and Windows (x64). Every target is built and smoke-tested on its native runner before upload; no Node.js or npm install is needed.

```bash
# macOS or Linux: download the matching binary, verify SHA256SUMS, install to ~/.local/bin
curl -fsSL https://raw.githubusercontent.com/zz-plant/refract/main/scripts/install.sh | sh

# Pin a version or choose the directory
REFRACT_VERSION=0.15.0 REFRACT_INSTALL_DIR="$HOME/bin" sh scripts/install.sh
```

```powershell
# Windows x64 (PowerShell)
irm https://raw.githubusercontent.com/zz-plant/refract/main/scripts/install.ps1 | iex
```

Or download a binary by hand from the release page and put it on your `PATH`. Releases include `SHA256SUMS` and build provenance. macOS notarization and Windows Authenticode signing run when the repository has signing secrets configured; without them, Gatekeeper or SmartScreen may warn on first launch.

`--cache` works in the standalone binary too: the binary's Bun runtime implements `node:sqlite`, so no separate install or Node.js is needed.

## Package managers

```bash
# with bun
bun add -g @refract-org/cli

# with npm
npm install -g @refract-org/cli
```

Then use the `refract` command (`wikihistory` works too):

```bash
refract analyze "Earth" --depth brief --json
```

### Homebrew (macOS and Linux)

```bash
brew install zz-plant/tap/refract
```

The [tap](https://github.com/zz-plant/homebrew-tap) installs the standalone binary from the latest release and refreshes daily. Winget, apt and rpm packages are not published yet; use the standalone binary or the install scripts above on those platforms.

## Docker

Pull the multi-arch image (Linux amd64 and arm64; signed with cosign and shipped with an SBOM):

```bash
docker run --rm ghcr.io/zz-plant/refract/cli:latest analyze "Bitcoin" --depth brief --json
```

Or build it from a checkout:

```bash
git clone https://github.com/zz-plant/refract.git
cd refract
docker build -t refract .
docker run --rm refract analyze "Bitcoin" --depth brief --json
```

## Python

```bash
pip install "git+https://github.com/zz-plant/refract.git#subdirectory=clients/python"
```

The PyPI trusted publisher for `refract-py` is not registered yet, so `pip install refract-py` will not resolve until that setup is done and a release is published. Until then, install from the repository as above.

The Python package wraps the CLI. Install `@refract-org/cli` with npm, download a standalone binary and point `REFRACT_BINARY` at it, or let the adapter fall back to `npx @refract-org/cli`. See the [Python SDK guide](python-sdk.md).

## From source

```bash
git clone https://github.com/zz-plant/refract.git
cd refract
bun install
bun run build
node packages/cli/dist/src/cli.js --version
```

Run the CLI as `node packages/cli/dist/src/cli.js <command>`, or put it on your
`PATH` with `bun link` inside `packages/cli`.

## Verify installation

```bash
refract --version
```

If you see a version number, you're set. If you get `SyntaxError: The requested module
'@refract-org/analyzers' does not provide an export named …` instead, you have version
0.5.7, which doesn't start. Run `npm install -g @refract-org/cli` to replace it.
