import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { runAnalyze } from "../commands/analyze.js";
import { runClaimHistory } from "../commands/claim.js";
import { readRevisionsFromSource, revisionSourceFromOptions, waybackTarget } from "../commands/revision-source.js";

function revisionXml(id: number, parent: number | undefined, day: number, text: string, comment = ""): string {
  return `    <revision>
      <id>${id}</id>${parent ? `\n      <parentid>${parent}</parentid>` : ""}
      <timestamp>2026-01-${String(day).padStart(2, "0")}T00:00:00Z</timestamp>
      <contributor><username>Editor${id}</username></contributor>
      <comment>${comment}</comment>
      <text xml:space="preserve">${text}</text>
    </revision>`;
}

const SOURCED = "The bridge opened in 2031.&lt;ref&gt;https://news.example/bridge&lt;/ref&gt;";
const DUMP = `<mediawiki>
  <page>
    <title>Bridge</title>
    <id>7</id>
${revisionXml(100, undefined, 1, "The bridge was planned.")}
${revisionXml(200, 100, 2, SOURCED)}
${revisionXml(300, 200, 3, "The bridge opened in 2031.")}
${revisionXml(400, 300, 4, SOURCED, "copyedit")}
  </page>
</mediawiki>`;

let dir: string;
let dump: string;
let repo: string;
let snapshots: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "refract-source-"));
  dump = join(dir, "export.xml");
  writeFileSync(dump, DUMP, "utf-8");

  // A rendered page saved on two dates, the second compressed.
  snapshots = join(dir, "snapshots");
  mkdirSync(join(snapshots, "guidance"), { recursive: true });
  writeFileSync(
    join(snapshots, "guidance", "2026-01-10T09-00-00Z.html"),
    "<nav><a href='/'>Home</a></nav><h1>Bridge guidance</h1><p>The bridge is inspected every two years.</p><h2>Closures</h2><p>Closures are announced one week ahead.</p>",
  );
  writeFileSync(
    join(snapshots, "guidance", "2026-03-02T09-00-00Z.html.gz"),
    gzipSync(
      "<nav><a href='/'>Home</a> <a href='/news'>News</a></nav><h1>Bridge guidance</h1><p>The bridge is inspected every year.</p><h2>Closures</h2><p>Closures are announced two weeks ahead.</p>",
    ),
  );

  // A Markdown file's history in a repository.
  repo = join(dir, "repo");
  mkdirSync(repo);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo });
  git("init", "-q");
  git("config", "user.email", "test@example.org");
  git("config", "user.name", "Test");
  writeFileSync(join(repo, "policy.md"), "# Data policy\n\nWe keep logs for **30 days**.\n");
  git("add", ".");
  git("commit", "-qm", "first");
  writeFileSync(
    join(repo, "policy.md"),
    "# Data policy\n\nWe keep logs for **90 days**.\n\n## Deletion\n\nOn request.\n",
  );
  git("commit", "-qam", "extend retention");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("revisionSourceFromOptions", () => {
  it("names the dump, the archive, the repository or the directory, and refuses two", () => {
    expect(revisionSourceFromOptions({})).toBeUndefined();
    expect(revisionSourceFromOptions({ dump: "x.xml" })).toEqual({ kind: "dump", path: "x.xml" });
    expect(revisionSourceFromOptions({ wayback: true })).toEqual({ kind: "wayback" });
    expect(revisionSourceFromOptions({ git: repo })).toEqual({ kind: "git", repo });
    expect(revisionSourceFromOptions({ snapshots: snapshots })).toEqual({ kind: "snapshots", dir: snapshots });
    expect(() => revisionSourceFromOptions({ dump: "x.xml", wayback: true })).toThrow(/not --dump and --wayback/);
    expect(() => revisionSourceFromOptions({ git: repo, snapshots })).toThrow(/not --git and --snapshots/);
  });

  it("refuses a repository or a directory that is not there", () => {
    expect(() => revisionSourceFromOptions({ git: snapshots })).toThrow(/not the top directory of a Git repository/);
    expect(() => revisionSourceFromOptions({ snapshots: join(dir, "missing") })).toThrow(/not a directory/);
  });
});

describe("waybackTarget", () => {
  it("uses a URL as given and builds an article URL from a title", () => {
    expect(waybackTarget("https://example.org/page")).toBe("https://example.org/page");
    expect(waybackTarget("ANI v. Wikimedia Foundation")).toBe(
      "https://en.wikipedia.org/wiki/ANI_v._Wikimedia_Foundation",
    );
    expect(waybackTarget("Каллас, Кая", "https://ru.wikipedia.org/w/api.php")).toBe(
      `https://ru.wikipedia.org/wiki/${encodeURIComponent("Каллас,_Кая")}`,
    );
  });
});

describe("readRevisionsFromSource", () => {
  const ids = async (range: Parameters<typeof readRevisionsFromSource>[2]) =>
    (await readRevisionsFromSource({ kind: "dump", path: dump }, "Bridge", range)).map((r) => r.revId);

  it("bounds by revision ID and keeps the latest or earliest N as asked", async () => {
    expect(await ids({})).toEqual([100, 200, 300, 400]);
    expect(await ids({ fromRevId: 200, toRevId: 300 })).toEqual([200, 300]);
    expect(await ids({ limit: 2, newest: true })).toEqual([300, 400]);
    expect(await ids({ limit: 2 })).toEqual([100, 200]);
    expect(await ids({ since: "2026-01-03T00:00:00Z" })).toEqual([300, 400]);
  });
});

describe("analysis from a dump", () => {
  it("reads only the file: no request leaves the machine", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("network used");
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { events, revisions, coverage } = await runAnalyze(
      "Bridge",
      "detailed",
      undefined,
      undefined,
      undefined,
      false,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { source: { kind: "dump", path: dump }, recordObservation: false },
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(revisions.map((r) => r.revId)).toEqual([100, 200, 300, 400]);
    // Parent links from the export make continuity checkable.
    expect(coverage?.status).toBe("complete");
    const types = events.map((e) => e.eventType);
    expect(types).toContain("citation_removed");
    // Revision 400 restores revision 200's text under a summary that says nothing.
    expect(events.find((e) => e.eventType === "revert_detected" && e.toRevisionId === 400)).toBeTruthy();
  });

  it("tracks a passage from a dump", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network used");
      }),
    );
    const result = await runClaimHistory(
      "Bridge",
      "opened in 2031",
      false,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        source: { kind: "dump", path: dump },
      },
    );
    expect(result.status).toBe("present");
    expect(result.revisions[0].revisionId).toBe(200);
  });
});

describe("analysis from a document's history", () => {
  const analyze = (source: NonNullable<Parameters<typeof runAnalyze>[11]>["source"], page: string) =>
    runAnalyze(
      page,
      "detailed",
      undefined,
      undefined,
      undefined,
      false,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        source,
        recordObservation: false,
      },
    );

  it("reads saved copies of a page as sections, offline, with the same output on every run", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("network used");
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});

    const first = await analyze({ kind: "snapshots", dir: snapshots }, "guidance");
    const second = await analyze({ kind: "snapshots", dir: snapshots }, "guidance");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(first.revisions.map((r) => r.timestamp)).toEqual(["2026-01-10T09:00:00.000Z", "2026-03-02T09:00:00.000Z"]);
    const removed = first.events.filter((e) => e.eventType === "sentence_removed").map((e) => [e.section, e.before]);
    expect(removed).toEqual(
      expect.arrayContaining([
        ["Bridge guidance", "The bridge is inspected every two years"],
        ["Closures", "Closures are announced one week ahead."],
      ]),
    );
    // No markup or navigation reaches an event.
    expect(JSON.stringify(first.events)).not.toMatch(/<h1>|<nav>|Home|News/);
    expect(JSON.stringify(second.events)).toBe(JSON.stringify(first.events));
  });

  it("reads a file's commits in a repository", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { events, revisions } = await analyze({ kind: "git", repo }, "policy.md");
    expect(revisions.map((r) => r.revId)).toEqual([1, 2]);
    expect(events.find((e) => e.eventType === "sentence_first_seen")?.after).toBe("We keep logs for 90 days");
    expect(events.some((e) => e.section === "Deletion")).toBe(true);
  });

  it("tracks a passage through a file's commits", async () => {
    const result = await runClaimHistory(
      "policy.md",
      "We keep logs",
      false,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        source: { kind: "git", repo },
      },
    );
    expect(result.status).toBe("modified");
    expect(result.revisions.map((r) => r.revisionId)).toEqual([1, 2]);
  });
});
