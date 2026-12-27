#!/usr/bin/env bun
/**
 * 08 — Citation capture with Blood Browser
 *
 * Refract records which URL a citation points at in a `citation_source` fact.
 * This example reads exported Refract events (NDJSON), collects those URLs,
 * and captures each source page with Blood Browser by Context.dev:
 *
 *   - markdown.md     rendered main content, for reading
 *   - metadata.json   title, description and canonical link
 *   - extract.json    a small structured record from the page
 *   - screenshot.png  the page as a picture
 *
 * Blood Browser is an optional external tool, not a Refract dependency:
 * https://github.com/context-dot-dev/blood-browser
 *
 * The captures are evidence recorded at capture time, never inputs to
 * Refract's analyzers. Each file is hashed into manifest.json so a review
 * can tell what was captured and whether it changed later.
 *
 * Usage:
 *   refract export "Page" --format ndjson > events.ndjson
 *   bun run examples/08-citation-capture.ts events.ndjson --out citation-captures
 *
 * Options:
 *   --input <path>       NDJSON file (or - for stdin); positional argument also works
 *   --out <dir>          output directory (default: citation-captures)
 *   --limit <n>          capture at most n unique URLs (default: 10)
 *   --formats <list>     comma-separated: markdown,metadata,extract,screenshot
 *   --binary <path>      Blood Browser executable (default: $BLOOD_BROWSER_BIN or blood-browser)
 *   --timeout <ms>       per-command timeout (default: 30000)
 *   --dry-run            list the URLs that would be captured, without a browser
 *   --json               print the manifest to stdout
 *   --help               show this help
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export type CaptureFormat = "markdown" | "metadata" | "extract" | "screenshot";

export interface CitationEventContext {
  eventId?: string;
  eventType: string;
  pageTitle?: string;
  fromRevisionId?: number;
  toRevisionId?: number;
  timestamp?: string;
}

export interface CitationSource {
  url: string;
  events: CitationEventContext[];
}

export interface CapturedFile {
  file: string;
  bytes: number;
  sha256: string;
}

export interface CaptureEntry {
  url: string;
  dir: string;
  events: CitationEventContext[];
  files: Partial<Record<CaptureFormat, CapturedFile>>;
  errors: string[];
}

export interface CaptureManifest {
  format: "refract-citation-capture/v1";
  generatedAt: string;
  bloodBrowserVersion: string | null;
  options: {
    limit: number;
    formats: CaptureFormat[];
    timeoutMs: number;
  };
  sources: CaptureEntry[];
  manifestHash: string;
}

export interface CommandResult {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error;
}

export type CommandRunner = (binary: string, args: string[], options: { timeoutMs: number }) => CommandResult;

const DEFAULT_FORMATS: CaptureFormat[] = ["markdown", "metadata", "extract", "screenshot"];
const ALL_FORMATS = new Set<string>(DEFAULT_FORMATS);
const EXTRACT_SPEC = {
  title: "title",
  description: { selector: 'meta[name="description"]', attr: "content" },
  canonical: {
    selector: 'link[rel="canonical"]',
    attr: "href",
    absolute: true,
  },
};

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The URLs named by `citation_source` facts in an exported Refract event stream. */
export function parseCitationSources(events: unknown[]): CitationSource[] {
  const byUrl = new Map<string, CitationSource>();
  for (const raw of events) {
    if (!raw || typeof raw !== "object") continue;
    const event = raw as Record<string, unknown>;
    const facts = Array.isArray(event.deterministicFacts)
      ? (event.deterministicFacts as Array<Record<string, unknown>>)
      : [];
    const urls: string[] = [];
    for (const fact of facts) {
      if (fact?.fact !== "citation_source") continue;
      const detail = typeof fact.detail === "string" ? fact.detail : "";
      const match = /(?:^|\s)url=(\S+)/.exec(detail);
      if (!match) continue;
      try {
        const parsed = new URL(match[1]);
        if (parsed.protocol === "http:" || parsed.protocol === "https:") {
          urls.push(parsed.href);
        }
      } catch {
        // Ignore malformed URLs in the evidence.
      }
    }
    if (urls.length === 0) continue;
    const attribution =
      event.attribution && typeof event.attribution === "object" ? (event.attribution as Record<string, unknown>) : {};
    const context: CitationEventContext = {
      eventId: typeof event.eventId === "string" ? event.eventId : undefined,
      eventType: typeof event.eventType === "string" ? event.eventType : "unknown",
      pageTitle:
        typeof event.pageTitle === "string"
          ? event.pageTitle
          : typeof attribution.pageTitle === "string"
            ? attribution.pageTitle
            : undefined,
      fromRevisionId: typeof event.fromRevisionId === "number" ? event.fromRevisionId : undefined,
      toRevisionId: typeof event.toRevisionId === "number" ? event.toRevisionId : undefined,
      timestamp: typeof event.timestamp === "string" ? event.timestamp : undefined,
    };
    for (const url of new Set(urls)) {
      const existing = byUrl.get(url);
      if (existing) {
        if (
          !existing.events.some((known) => known.eventId === context.eventId && known.eventType === context.eventType)
        ) {
          existing.events.push(context);
        }
      } else {
        byUrl.set(url, { url, events: [context] });
      }
    }
  }
  return [...byUrl.values()];
}

/** Parse an NDJSON event stream; blank lines are ignored. */
export function parseNdjson(text: string): unknown[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as unknown);
}

export const defaultRunner: CommandRunner = (binary, args, { timeoutMs }) => {
  const result = spawnSync(binary, args, {
    encoding: "utf8",
    timeout: timeoutMs + 5000,
    maxBuffer: 32 * 1024 * 1024,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error,
  };
};

function commandFailed(result: CommandResult): string | null {
  if (result.error) return result.error.message;
  if (result.status !== 0) {
    return result.stderr.trim() || result.stdout.trim() || `exited with status ${result.status}`;
  }
  return null;
}

function captureDirFor(url: string): string {
  return sha256(url).slice(0, 16);
}

/** Capture one URL into `outDir/captures/<hash>/`. */
export function captureUrl(
  source: CitationSource,
  outDir: string,
  options: {
    formats: CaptureFormat[];
    binary: string;
    timeoutMs: number;
    runner?: CommandRunner;
  },
): CaptureEntry {
  const runner = options.runner ?? defaultRunner;
  const dirName = captureDirFor(source.url);
  const dir = join(outDir, "captures", dirName);
  mkdirSync(dir, { recursive: true });
  const entry: CaptureEntry = {
    url: source.url,
    dir: join("captures", dirName),
    events: source.events,
    files: {},
    errors: [],
  };
  const timeout = String(options.timeoutMs);

  const recordFile = (format: CaptureFormat, path: string, name: string) => {
    if (!existsSync(path)) {
      entry.errors.push(`${format}: no output file was written`);
      return;
    }
    const bytes = readFileSync(path);
    entry.files[format] = {
      file: join(entry.dir, name),
      bytes: statSync(path).size,
      sha256: sha256(bytes),
    };
  };

  for (const format of options.formats) {
    if (format === "markdown") {
      const path = join(dir, "markdown.md");
      const result = runner(options.binary, ["markdown", source.url, "--main-only", "--timeout", timeout, "-o", path], {
        timeoutMs: options.timeoutMs,
      });
      const failure = commandFailed(result);
      if (failure) entry.errors.push(`markdown: ${failure}`);
      else recordFile("markdown", path, "markdown.md");
    } else if (format === "metadata") {
      const result = runner(options.binary, ["metadata", source.url, "--timeout", timeout], {
        timeoutMs: options.timeoutMs,
      });
      const failure = commandFailed(result);
      if (failure) {
        entry.errors.push(`metadata: ${failure}`);
      } else {
        const path = join(dir, "metadata.json");
        writeFileSync(path, result.stdout);
        recordFile("metadata", path, "metadata.json");
      }
    } else if (format === "extract") {
      const result = runner(
        options.binary,
        ["extract", source.url, "--timeout", timeout, "--spec", JSON.stringify(EXTRACT_SPEC)],
        { timeoutMs: options.timeoutMs },
      );
      const failure = commandFailed(result);
      if (failure) {
        entry.errors.push(`extract: ${failure}`);
      } else {
        const path = join(dir, "extract.json");
        writeFileSync(path, result.stdout);
        recordFile("extract", path, "extract.json");
      }
    } else if (format === "screenshot") {
      const path = join(dir, "screenshot.png");
      const result = runner(
        options.binary,
        [
          "screenshot",
          source.url,
          "--viewport",
          "1280x800",
          "--animations",
          "freeze",
          "--timeout",
          timeout,
          "-o",
          path,
        ],
        { timeoutMs: options.timeoutMs },
      );
      const failure = commandFailed(result);
      if (failure) entry.errors.push(`screenshot: ${failure}`);
      else recordFile("screenshot", path, "screenshot.png");
    }
  }
  return entry;
}

export function captureCitations(options: {
  sources: CitationSource[];
  outDir: string;
  limit?: number;
  formats?: CaptureFormat[];
  binary?: string;
  timeoutMs?: number;
  runner?: CommandRunner;
}): CaptureManifest {
  const limit = options.limit ?? 10;
  const formats = options.formats ?? DEFAULT_FORMATS;
  const binary = options.binary ?? "blood-browser";
  const timeoutMs = options.timeoutMs ?? 30_000;
  const outDir = resolve(options.outDir);
  mkdirSync(outDir, { recursive: true });
  const runner = options.runner ?? defaultRunner;

  const versionResult = runner(binary, ["version"], { timeoutMs });
  const versionFailure = commandFailed(versionResult);
  if (versionFailure) {
    throw new Error(
      `Blood Browser (${binary}) is not available: ${versionFailure}\n` +
        "Install it from https://github.com/context-dot-dev/blood-browser or set BLOOD_BROWSER_BIN.",
    );
  }
  const bloodBrowserVersion = versionResult.stdout.trim() || null;

  const sources = options.sources
    .slice(0, limit)
    .map((source) => captureUrl(source, outDir, { formats, binary, timeoutMs, runner }));
  const base = {
    format: "refract-citation-capture/v1" as const,
    bloodBrowserVersion,
    options: { limit, formats, timeoutMs },
    sources,
  };
  const manifest: CaptureManifest = {
    ...base,
    generatedAt: new Date().toISOString(),
    manifestHash: sha256(JSON.stringify(base)),
  };
  writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

interface CliOptions {
  input?: string;
  outDir: string;
  limit: number;
  formats: CaptureFormat[];
  binary: string;
  timeoutMs: number;
  dryRun: boolean;
  json: boolean;
  help: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    outDir: "citation-captures",
    limit: 10,
    formats: DEFAULT_FORMATS,
    binary: process.env.BLOOD_BROWSER_BIN ?? "blood-browser",
    timeoutMs: 30_000,
    dryRun: false,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === undefined) throw new Error(`${arg} needs a value`);
      return next;
    };
    if (arg === "--input") options.input = value();
    else if (arg === "--out") options.outDir = value();
    else if (arg === "--limit") {
      const limit = Number(value());
      if (!Number.isInteger(limit) || limit < 1) {
        throw new Error("--limit must be a positive integer");
      }
      options.limit = limit;
    } else if (arg === "--formats") {
      const formats = value()
        .split(",")
        .map((format) => format.trim())
        .filter(Boolean);
      const invalid = formats.filter((format) => !ALL_FORMATS.has(format));
      if (invalid.length > 0 || formats.length === 0) {
        throw new Error(`--formats accepts ${[...ALL_FORMATS].join(", ")}; got ${invalid.join(", ") || "nothing"}`);
      }
      options.formats = formats as CaptureFormat[];
    } else if (arg === "--binary") options.binary = value();
    else if (arg === "--timeout") {
      const timeout = Number(value());
      if (!Number.isFinite(timeout) || timeout <= 0) {
        throw new Error("--timeout must be a positive number of milliseconds");
      }
      options.timeoutMs = timeout;
    } else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg.startsWith("-") && arg !== "-") {
      throw new Error(`unknown option: ${arg}`);
    } else if (!options.input) options.input = arg;
    else throw new Error(`unexpected argument: ${arg}`);
  }
  return options;
}

function usage(): string {
  return `Usage: bun run examples/08-citation-capture.ts <events.ndjson> [options]

Options:
  --input <path>       NDJSON file (or - for stdin); positional argument also works
  --out <dir>          output directory (default: citation-captures)
  --limit <n>          capture at most n unique URLs (default: 10)
  --formats <list>     comma-separated: markdown,metadata,extract,screenshot
  --binary <path>      Blood Browser executable (default: $BLOOD_BROWSER_BIN or blood-browser)
  --timeout <ms>       per-command timeout (default: 30000)
  --dry-run            list the URLs that would be captured, without a browser
  --json               print the manifest to stdout
  --help               show this help
`;
}

export async function runCli(argv: string[]): Promise<void> {
  let options: CliOptions;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(`error: ${errorMessage(error)}\n`);
    console.error(usage());
    process.exit(1);
  }
  if (options.help) {
    console.log(usage());
    return;
  }
  if (!options.input) {
    console.error(`error: an NDJSON input file is required\n`);
    console.error(usage());
    process.exit(1);
  }
  const text = options.input === "-" ? readFileSync(0, "utf8") : readFileSync(options.input, "utf8");
  const sources = parseCitationSources(parseNdjson(text));
  if (sources.length === 0) {
    console.log("No citation_source URLs found in the input.");
    return;
  }
  if (options.dryRun) {
    const selected = sources.slice(0, options.limit);
    if (options.json) {
      console.log(JSON.stringify({ dryRun: true, total: sources.length, urls: selected }, null, 2));
    } else {
      console.log(`${selected.length} of ${sources.length} unique citation URLs would be captured:`);
      for (const source of selected) {
        console.log(`  ${source.url} (${source.events.length} event(s))`);
      }
    }
    return;
  }

  let manifest: CaptureManifest;
  try {
    manifest = captureCitations({
      sources,
      outDir: options.outDir,
      limit: options.limit,
      formats: options.formats,
      binary: options.binary,
      timeoutMs: options.timeoutMs,
    });
  } catch (error) {
    console.error(`error: ${errorMessage(error)}`);
    process.exit(1);
  }
  const failures = manifest.sources.reduce((count, source) => count + source.errors.length, 0);
  if (options.json) {
    console.log(JSON.stringify(manifest, null, 2));
  } else {
    console.log(`Captured ${manifest.sources.length} citation source(s) into ${resolve(options.outDir)}`);
    for (const source of manifest.sources) {
      const files = Object.keys(source.files).length;
      console.log(
        `  ${source.url}: ${files} file(s)${source.errors.length ? `, ${source.errors.length} error(s)` : ""}`,
      );
      for (const error of source.errors) console.error(`    ${error}`);
    }
    console.log(`Manifest: ${join(resolve(options.outDir), "manifest.json")}`);
  }
  if (failures > 0) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await runCli(process.argv.slice(2));
}
