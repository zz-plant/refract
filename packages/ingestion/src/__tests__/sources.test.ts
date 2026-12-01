import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GitRevisionSource } from "../git-source.js";
import { SnapshotDirectorySource, snapshotTimestamp } from "../snapshot-source.js";

describe("SnapshotDirectorySource", () => {
  it("yields revisions from in-memory snapshot items in chronological order", async () => {
    const source = new SnapshotDirectorySource({
      snapshots: {
        TestDocument: [
          { timestamp: "2026-02-01T00:00:00Z", content: "Second revision", comment: "v2" },
          { timestamp: "2026-01-01T00:00:00Z", content: "First revision", comment: "v1" },
        ],
      },
    });

    const revs = [];
    for await (const rev of source.revisions("TestDocument")) {
      revs.push(rev);
    }

    expect(revs).toHaveLength(2);
    expect(revs[0].content).toBe("First revision");
    expect(revs[0].revId).toBe(1);
    expect(revs[1].content).toBe("Second revision");
    expect(revs[1].revId).toBe(2);
  });

  it("filters revisions by date and limit", async () => {
    const source = new SnapshotDirectorySource({
      snapshots: {
        Doc: [
          { timestamp: "2026-01-01T00:00:00Z", content: "A" },
          { timestamp: "2026-01-05T00:00:00Z", content: "B" },
          { timestamp: "2026-01-10T00:00:00Z", content: "C" },
        ],
      },
    });

    const revs = [];
    for await (const rev of source.revisions("Doc", {
      start: new Date("2026-01-02T00:00:00Z"),
      limit: 1,
    })) {
      revs.push(rev);
    }

    expect(revs).toHaveLength(1);
    expect(revs[0].content).toBe("B");
  });
});

describe("GitRevisionSource", () => {
  it("returns empty stream for non-existent repo path", async () => {
    const source = new GitRevisionSource({ repoPath: "/tmp/non-existent-repo-refract-12345" });
    const revs = [];
    for await (const rev of source.revisions("README.md")) {
      revs.push(rev);
    }
    expect(revs).toHaveLength(0);
  });
});

describe("snapshotTimestamp", () => {
  it("reads a date, a time with colons, and a time with dashes", () => {
    expect(snapshotTimestamp("2026-01-15_doc.txt")).toBe("2026-01-15T00:00:00.000Z");
    expect(snapshotTimestamp("2026-01-15T10:30:00Z.html")).toBe("2026-01-15T10:30:00.000Z");
    // File systems without ":" need this form; it threw before.
    expect(snapshotTimestamp("2026-01-15T10-30-00Z.html")).toBe("2026-01-15T10:30:00.000Z");
    expect(snapshotTimestamp("guide-2026-01-15T10-30-00.html.gz")).toBe("2026-01-15T10:30:00.000Z");
    expect(snapshotTimestamp("2026-02-30.html")).toBeUndefined();
    expect(snapshotTimestamp("guide.html")).toBeUndefined();
  });
});

describe("SnapshotDirectorySource on a directory", () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "refract-snapshots-"));
    mkdirSync(join(dir, "guide"));
    writeFileSync(join(dir, "guide", "2026-01-10T09-00-00Z.html"), "<h2>Closures</h2><p>One week ahead.</p>");
    writeFileSync(
      join(dir, "guide", "2026-03-02T09-00-00Z.html.gz"),
      gzipSync("<h2>Closures</h2><p>Two weeks ahead.</p>"),
    );
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const read = async (normalize?: boolean) => {
    const revs = [];
    for await (const rev of new SnapshotDirectorySource({ baseDir: dir, normalize }).revisions("guide")) revs.push(rev);
    return revs;
  };

  it("decompresses .gz files and dates each file by its name", async () => {
    const revs = await read();
    expect(revs.map((r) => r.timestamp)).toEqual(["2026-01-10T09:00:00.000Z", "2026-03-02T09:00:00.000Z"]);
    expect(revs[1].content).toBe("<h2>Closures</h2><p>Two weeks ahead.</p>");
  });

  it("normalizes each file by its format when asked", async () => {
    const revs = await read(true);
    expect(revs.map((r) => r.content)).toEqual([
      "== Closures ==\n\nOne week ahead.\n",
      "== Closures ==\n\nTwo weeks ahead.\n",
    ]);
  });
});

describe("GitRevisionSource on a repository", () => {
  let repo: string;
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf-8" });
  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), "refract-git-"));
    git("init", "-q");
    git("config", "user.email", "test@example.org");
    git("config", "user.name", "Test");
    writeFileSync(join(repo, "policy.md"), "# Policy\n\nLogs are kept for **30 days**.\n");
    git("add", ".");
    git("commit", "-qm", "first");
    writeFileSync(join(repo, "policy.md"), "# Policy\n\nLogs are kept for **90 days**.\n");
    git("commit", "-qam", "extend retention");
  });
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  it("yields each commit that changed the file, oldest first, normalized when asked", async () => {
    const revs = [];
    for await (const rev of new GitRevisionSource({ repoPath: repo, normalize: true }).revisions("policy.md"))
      revs.push(rev);
    expect(revs.map((r) => r.revId)).toEqual([1, 2]);
    expect(revs.map((r) => r.comment.replace(/^\[[0-9a-f]{7}\] /, ""))).toEqual(["first", "extend retention"]);
    expect(revs[1].content).toBe("= Policy =\n\nLogs are kept for 90 days.\n");
    // The commit's author is not read: a revision names no one.
    expect(revs.every((r) => r.user === undefined)).toBe(true);
  });
});
