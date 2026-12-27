---
title: "Installation"
description: "Run the CLI as node packages/cli/dist/src/cli.js <command>, or put it on your PATH with bun link inside packages/cli."
---

## System requirements

- **Node.js** 20+ or **Bun** v1.2+
- **macOS** or **Linux** (Windows not yet supported)
- **Bun and a source checkout**, but only if you want `--cache`. Caching needs `@refract-org/persistence`, which uses `bun:sqlite` and isn't published to npm. Everything else works with Node.js.

## Without installing

Run it straight from npm:

```bash
npx @refract-org/cli analyze "Earth" --depth brief
```

Or, if you have Bun:

```bash
bunx @refract-org/cli analyze "Earth" --depth brief
```

## Standalone binary

Each [GitHub release](https://github.com/zz-plant/refract/releases) attaches self-contained `refract` binaries for macOS (Apple Silicon and Intel), Linux (x64 and arm64) and Windows (x64), with `SHA256SUMS` and build provenance. Download the one for your platform and put it on your `PATH`; no Node.js or npm install is needed. Caching with `--cache` still needs Bun and a source checkout.

## Local install

```bash
# with bun
bun add -g @refract-org/cli

# with npm
npm install -g @refract-org/cli
```

Then use the `refract` command (`wikihistory` works too):

```bash
refract analyze "Earth" --depth brief
```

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

## Docker

Build the image from a checkout, then pass it any `refract` command:

```bash
git clone https://github.com/zz-plant/refract.git
cd refract
docker build -t refract .
docker run --rm refract analyze "Bitcoin" --depth brief --json
```

## Verify installation

```bash
refract --version
```

If you see a version number, you're set. If you get `SyntaxError: The requested module
'@refract-org/analyzers' does not provide an export named …` instead, you have version
0.5.7, which doesn't start. Run `npm install -g @refract-org/cli` to replace it.
