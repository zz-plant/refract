import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FAKE_API, installFakeMediaWiki } from "../../tests/support/fake-mediawiki.js";
import { buildBenchmark, eventsFile, PAGES } from "../build-benchmark.js";

// The script starts the compiled CLI (packages/cli/dist/src/cli.js), which a fetch replaced in this
// process can't reach, so a local server passes its requests on to the fake wiki.
let server: Server;
let options: string[];
let restore: () => void;
let dir: string;

beforeAll(async () => {
  restore = installFakeMediaWiki();
  server = createServer(async (req, res) => {
    const query = new URL(req.url ?? "/", "http://localhost").search;
    if (query.includes("Nothing_here")) {
      res.end(JSON.stringify({ query: { pages: [{ title: "Nothing here", missing: true }], logevents: [] } }));
      return;
    }
    const reply = await fetch(`${FAKE_API}${query}`);
    res.setHeader("Content-Type", "application/json");
    res.end(await reply.text());
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("port unavailable");
  options = ["--api", `http://127.0.0.1:${address.port}/w/api.php`];
});

afterAll(async () => {
  await new Promise<void>((done) => server.close(() => done()));
  restore();
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "refract-benchmark-"));
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe("buildBenchmark", () => {
  it("writes a page's events, one JSON object a line", async () => {
    expect(await buildBenchmark(dir, ["Earth"], options)).toEqual([]);
    const events = readFileSync(join(dir, "Earth.jsonl"), "utf8")
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(events.map((event) => event.eventType)).toContain("sentence_first_seen");
    expect(events.every((event) => event.eventId)).toBe(true);
  });

  it("reports a page with no events, leaves no file for it, and goes on to the next", async () => {
    expect(await buildBenchmark(dir, ["Nothing_here", "Earth"], options)).toEqual(["Nothing_here"]);
    expect(readdirSync(dir)).toEqual(["Earth.jsonl"]);
  });

  it("reports a page whose export fails", async () => {
    expect(await buildBenchmark(dir, ["Earth"], ["--no-such-flag"])).toEqual(["Earth"]);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("exports again over an empty file, and leaves a file with events alone", async () => {
    writeFileSync(join(dir, "Earth.jsonl"), "");
    writeFileSync(join(dir, "Russia.jsonl"), "{}\n");
    expect(await buildBenchmark(dir, ["Earth", "Russia"], options)).toEqual([]);
    expect(readFileSync(join(dir, "Earth.jsonl"), "utf8")).toContain("eventType");
    expect(readFileSync(join(dir, "Russia.jsonl"), "utf8")).toBe("{}\n");
  });
});

it("covers the pages BENCHMARK.md lists, in its order, with a file each", () => {
  const listed = [...readFileSync("BENCHMARK.md", "utf8").matchAll(/^\| `([^`]+)` \| en\.wikipedia\.org \|/gm)];
  expect(PAGES).toEqual(listed.map((row) => row[1]));
  expect(new Set(PAGES.map(eventsFile)).size).toBe(PAGES.length);
});
