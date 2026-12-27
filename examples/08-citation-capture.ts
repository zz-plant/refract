#!/usr/bin/env bun
/**
 * 08 — Citation capture with Blood Browser
 *
 * Reads exported Refract events (NDJSON), collects the URLs named by
 * `citation_source` facts, and captures each page with Blood Browser by
 * Context.dev (markdown, metadata, extracted fields and a screenshot), plus
 * a hash manifest. Blood Browser is optional and external to Refract.
 *
 * Usage:
 *   refract export "Page" --format ndjson > events.ndjson
 *   bun run examples/08-citation-capture.ts events.ndjson --out citation-captures
 *
 * The implementation lives in scripts/citation-capture.ts so the root test
 * suite can exercise it; `--help` lists every option.
 */

import { runCli } from "../scripts/citation-capture.ts";

await runCli(process.argv.slice(2));
