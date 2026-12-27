import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import {
  type CommandRunner,
  captureCitations,
  parseCitationSources,
  parseNdjson,
} from "../scripts/citation-capture.js";

const execute = promisify(execFile);
const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "refract-citation-capture-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const sha256 = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");

function event(overrides: Record<string, unknown>) {
  return {
    eventType: "citation_added",
    eventId: "evt-1",
    fromRevisionId: 10,
    toRevisionId: 11,
    timestamp: "2026-12-26T00:00:00Z",
    attribution: { pageTitle: "Example" },
    deterministicFacts: [
      {
        fact: "citation_source",
        detail: "domain=example.org url=https://example.org/source",
      },
    ],
    ...overrides,
  };
}

describe("parseCitationSources", () => {
  it("deduplicates citation_source URLs and keeps their event context", () => {
    const sources = parseCitationSources([
      event({}),
      event({ eventId: "evt-2", eventType: "citation_removed" }),
      event({
        eventId: "evt-3",
        deterministicFacts: [
          { fact: "citation_source", detail: "domain=news.test url=https://news.test/a" },
          { fact: "citation_source", detail: "domain=bad.test url=javascript:alert(1)" },
        ],
      }),
      event({ eventId: "evt-4", deterministicFacts: [] }),
    ]);
    expect(sources.map((source) => source.url)).toEqual(["https://example.org/source", "https://news.test/a"]);
    expect(sources[0].events).toHaveLength(2);
    expect(sources[0].events[0]).toMatchObject({
      eventId: "evt-1",
      eventType: "citation_added",
      pageTitle: "Example",
      fromRevisionId: 10,
      toRevisionId: 11,
    });
  });

  it("parses NDJSON and ignores blank lines", () => {
    expect(parseNdjson('{"a":1}\n\n{"b":2}\n')).toEqual([{ a: 1 }, { b: 2 }]);
  });
});

describe("captureCitations", () => {
  it("writes captures, hashes them, and bounds the URL list", () => {
    const outDir = tempDir();
    const calls: string[][] = [];
    const runner: CommandRunner = (binary, args) => {
      calls.push([binary, ...args]);
      if (args[0] === "version") {
        return { status: 0, stdout: "blood-browser 0.1.1\n", stderr: "" };
      }
      const outputIndex = args.indexOf("-o");
      if (args[0] === "markdown") {
        writeFileSync(args[outputIndex + 1], "# Captured page\n");
        return { status: 0, stdout: "", stderr: "" };
      }
      if (args[0] === "screenshot") {
        writeFileSync(args[outputIndex + 1], Buffer.from([137, 80, 78, 71]));
        return { status: 0, stdout: "", stderr: "" };
      }
      if (args[0] === "metadata") {
        return { status: 0, stdout: '{"title":"Captured"}\n', stderr: "" };
      }
      if (args[0] === "extract") {
        return { status: 0, stdout: '{"title":"Captured"}\n', stderr: "" };
      }
      return { status: 1, stdout: "", stderr: "unexpected command" };
    };
    const sources = [
      { url: "https://example.org/source", events: [] },
      { url: "https://example.org/second", events: [] },
    ];
    const manifest = captureCitations({
      sources,
      outDir,
      limit: 1,
      binary: "blood-browser",
      runner,
    });

    expect(manifest.format).toBe("refract-citation-capture/v1");
    expect(manifest.bloodBrowserVersion).toBe("blood-browser 0.1.1");
    expect(manifest.sources).toHaveLength(1);
    const entry = manifest.sources[0];
    expect(entry.errors).toEqual([]);
    expect(entry.files.markdown?.sha256).toBe(sha256("# Captured page\n"));
    expect(entry.files.screenshot?.sha256).toBe(sha256(Buffer.from([137, 80, 78, 71])));
    expect(entry.files.metadata?.bytes).toBe(21);
    expect(existsSync(join(outDir, "manifest.json"))).toBe(true);
    expect(JSON.parse(readFileSync(join(outDir, "manifest.json"), "utf-8"))).toMatchObject({
      manifestHash: manifest.manifestHash,
    });
    expect(calls.filter((call) => call[0] === "blood-browser")).toHaveLength(5);
    expect(calls.some((call) => call.includes("--main-only"))).toBe(true);
  });

  it("records a failed format and still writes the manifest", () => {
    const outDir = tempDir();
    const runner: CommandRunner = (_binary, args) => {
      if (args[0] === "version") {
        return { status: 0, stdout: "blood-browser 0.1.1\n", stderr: "" };
      }
      return { status: 1, stdout: "", stderr: "blocked by robots" };
    };
    const manifest = captureCitations({
      sources: [{ url: "https://example.org/source", events: [] }],
      outDir,
      formats: ["markdown"],
      runner,
    });
    expect(manifest.sources[0].files).toEqual({});
    expect(manifest.sources[0].errors).toEqual(["markdown: blocked by robots"]);
  });

  it("explains how to install Blood Browser when the binary is missing", () => {
    const outDir = tempDir();
    const runner: CommandRunner = () => ({
      status: null,
      stdout: "",
      stderr: "",
      error: new Error("spawnSync blood-browser ENOENT"),
    });
    expect(() =>
      captureCitations({
        sources: [{ url: "https://example.org/source", events: [] }],
        outDir,
        runner,
      }),
    ).toThrow(/not available.*github.com\/context-dot-dev\/blood-browser/s);
  });
});

describe("citation capture CLI", () => {
  it("lists citation URLs with --dry-run and needs no browser", async () => {
    const dir = tempDir();
    const input = join(dir, "events.ndjson");
    writeFileSync(input, `${JSON.stringify(event({}))}\n${JSON.stringify(event({ eventId: "evt-2" }))}\n`);
    const example = resolve("examples/08-citation-capture.ts");
    const { stdout } = await execute("bun", ["run", example, input, "--dry-run", "--json"], { encoding: "utf8" });
    const result = JSON.parse(stdout) as {
      dryRun: boolean;
      total: number;
      urls: Array<{ url: string; events: unknown[] }>;
    };
    expect(result).toMatchObject({ dryRun: true, total: 1 });
    expect(result.urls[0]).toMatchObject({
      url: "https://example.org/source",
      events: [{ eventId: "evt-1" }, { eventId: "evt-2" }],
    });
  });
});
