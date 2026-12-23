import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sourceAttribution } from "@refract-org/ingestion";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FAKE_API, installFakeMediaWiki } from "../../../../tests/support/fake-mediawiki.js";
import { attributionFor, attributionLines } from "../attribution.js";
import { runBatchExport } from "../commands/export.js";
import { runField } from "../commands/field.js";
import { handleToolCall } from "../commands/mcp.js";
import { runVisualize } from "../commands/visualize.js";
import { cli } from "../index.js";

const WIKIPEDIA = "https://en.wikipedia.org/w/api.php";

describe("attributionFor", () => {
  it("credits the wiki read, English Wikipedia by default", () => {
    expect(attributionFor("Earth")).toEqual(sourceAttribution("Earth", WIKIPEDIA));
    expect(attributionFor("Earth", FAKE_API)?.license).toBeUndefined();
  });

  it("does not take a dump for English Wikipedia's, and takes --api's word for whose it is", () => {
    const dump = { kind: "dump" as const, path: "x.xml" };
    expect(attributionFor("Earth", undefined, dump)).toEqual(sourceAttribution("Earth", null));
    expect(attributionFor("Erde", "https://de.wikipedia.org/w/api.php", dump)?.license).toBe("CC BY-SA 4.0");
  });

  it("credits an archived page by its own address, with no license claimed", () => {
    const credit = attributionFor("https://example.org/policy", undefined, { kind: "wayback" });
    expect(credit).toMatchObject({ url: "https://example.org/policy" });
    expect(credit?.license).toBeUndefined();
    expect(attributionFor("Earth", undefined, { kind: "wayback" })?.license).toBe("CC BY-SA 4.0");
  });

  it("gives none for the operator's own documents", () => {
    expect(attributionFor("a.md", undefined, { kind: "git", repo: "." })).toBeUndefined();
    expect(attributionFor("a", undefined, { kind: "snapshots", dir: "." })).toBeUndefined();
    expect(attributionLines(undefined)).toEqual([]);
  });
});

describe("credit in what Refract writes", () => {
  let restore: () => void;
  let dir: string;
  beforeAll(() => {
    restore = installFakeMediaWiki();
  });
  afterAll(() => restore());
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "refract-credit-"));
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });
  const printed = async (run: () => Promise<unknown>): Promise<string> => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await run();
    const output = log.mock.calls.map(([line]) => String(line)).join("\n");
    log.mockRestore();
    return output;
  };

  // What .github/workflows/observe.yml commits to observations/.
  it("is on every line of analyze --json", async () => {
    const lines = (await printed(() => cli(["analyze", "Earth", "--api", WIKIPEDIA, "--json"]))).split("\n");
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(JSON.parse(line).attribution).toEqual(sourceAttribution("Earth"));
  });

  it("names each page's own source in a batch export", async () => {
    const lines: string[] = [];
    await runBatchExport(["Earth", "Mars"], { apiUrl: WIKIPEDIA, write: (line) => lines.push(line) });
    const credited = lines.map((line) => JSON.parse(line)).map((e) => [e.pageTitle, e.attribution.pageTitle]);
    expect(new Set(credited.map(String))).toEqual(new Set(["Earth,Earth", "Mars,Mars"]));
  });

  it("is on a field history and in a comment of each diagram", async () => {
    const field = await printed(() =>
      runField("Earth", { param: "x" }, WIKIPEDIA, undefined, undefined, {}, { json: true }),
    );
    expect(JSON.parse(field).attribution).toEqual(sourceAttribution("Earth"));
    expect((await printed(() => runVisualize("Earth", "mermaid", true, WIKIPEDIA))).split("\n")[1]).toMatch(
      /^%% Source: /,
    );
    expect((await printed(() => runVisualize("Earth", "dot", true, WIKIPEDIA))).split("\n")[0]).toMatch(
      /^\/\/ Source: /,
    );
  });

  it("is in cron's saved observation and report", async () => {
    const pages = join(dir, "pages.txt");
    writeFileSync(pages, "Earth\n");
    const { runCron } = await import("../commands/cron.js");
    await printed(() => runCron(pages, 720, WIKIPEDIA, dir));
    const read = (kind: string) => JSON.parse(readFileSync(join(dir, kind, "Earth.json"), "utf-8"));
    expect(read("observations")[0].attribution).toEqual(sourceAttribution("Earth"));
    expect(read("reports").attribution).toEqual(sourceAttribution("Earth"));
  });

  it("is in every MCP answer that carries a page's text", async () => {
    const answer = async (name: string, args: Record<string, unknown>) =>
      (await handleToolCall(name, { page: "Earth", api: WIKIPEDIA, ...args })).content[0].text;
    const credit = sourceAttribution("Earth");

    for (const text of [await answer("analyze", {}), await answer("claim", { text: "mostly nitrogen" })]) {
      expect(text).toContain(credit.notice);
      expect(text).toContain(credit.url);
      expect(text).toContain(credit.licenseUrl);
    }
    expect(JSON.parse(await answer("export", {})).attribution).toEqual(credit);
    expect(JSON.parse(await answer("snapshot", { at: "2024-02-01" })).attribution).toEqual(credit);
    expect(JSON.parse(await answer("get_statement_history", { statement: "mostly nitrogen" })).attribution).toEqual(
      credit,
    );
    const review = JSON.parse(await answer("review", { pages: ["Earth"], stateDir: dir }));
    expect(review.pages[0].attribution).toEqual(credit);
  });
});
