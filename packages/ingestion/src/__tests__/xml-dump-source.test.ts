import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import type { Revision } from "@refract-org/evidence-graph";
import { describe, expect, it } from "vitest";
import { type DumpChunks, revisionsFromDumpStream, XmlDumpRevisionSource } from "../xml-dump-source.js";

const SAMPLE_DUMP = `<?xml version="1.0"?>
<mediawiki xmlns="http://www.mediawiki.org/xml/export-0.11/">
  <page>
    <title>Earth</title>
    <ns>0</ns>
    <id>1</id>
    <revision>
      <id>10</id>
      <timestamp>2026-01-01T00:00:00Z</timestamp>
      <contributor><username>Alice</username><id>100</id></contributor>
      <comment>first revision</comment>
      <text>Hello world</text>
      <sha1>abc</sha1>
    </revision>
    <revision>
      <id>20</id>
      <timestamp>2026-02-01T00:00:00Z</timestamp>
      <contributor><username>Bob</username><id>200</id></contributor>
      <comment>added content</comment>
      <text>Hello world. More content here.</text>
      <sha1>def</sha1>
    </revision>
  </page>
  <page>
    <title>Mars</title>
    <ns>0</ns>
    <id>2</id>
    <revision>
      <id>30</id>
      <timestamp>2026-03-01T00:00:00Z</timestamp>
      <contributor><username>Carol</username><id>300</id></contributor>
      <comment>mars revision</comment>
      <text>Mars content</text>
      <sha1>ghi</sha1>
    </revision>
  </page>
</mediawiki>`;

const SAMPLE_ENTITIES = `<?xml version="1.0"?>
<mediawiki xmlns="http://www.mediawiki.org/xml/export-0.11/">
  <page>
    <title>Foo &amp; Bar</title>
    <ns>0</ns>
    <id>3</id>
    <revision>
      <id>40</id>
      <timestamp>2026-04-01T00:00:00Z</timestamp>
      <contributor><username>Dave</username><id>400</id></contributor>
      <comment>with &amp; entities</comment>
      <text>Text with &lt;tags&gt; &amp; entities.</text>
      <sha1>jkl</sha1>
    </revision>
  </page>
</mediawiki>`;

describe("XmlDumpRevisionSource", () => {
  it("yields revisions for matching page title", async () => {
    const dir = mkdtempSync(join(tmpdir(), "refract-xml-test-"));
    const filePath = join(dir, "dump.xml");
    writeFileSync(filePath, SAMPLE_DUMP, "utf-8");

    const source = new XmlDumpRevisionSource(filePath);
    const revs: Array<{ revId: number; pageTitle: string; content: string }> = [];
    for await (const rev of source.revisions("Earth")) {
      revs.push(rev);
    }

    rmSync(dir, { recursive: true });

    expect(revs).toHaveLength(2);
    expect(revs[0].revId).toBe(10);
    expect(revs[0].pageTitle).toBe("Earth");
    expect(revs[0].content).toBe("Hello world");
    expect(revs[1].revId).toBe(20);
    expect(revs[1].content).toBe("Hello world. More content here.");
  });

  it("returns empty for non-existent page", async () => {
    const dir = mkdtempSync(join(tmpdir(), "refract-xml-test-"));
    const filePath = join(dir, "dump.xml");
    writeFileSync(filePath, SAMPLE_DUMP, "utf-8");

    const source = new XmlDumpRevisionSource(filePath);
    const revs: Array<unknown> = [];
    for await (const rev of source.revisions("Venus")) {
      revs.push(rev);
    }

    rmSync(dir, { recursive: true });
    expect(revs).toEqual([]);
  });

  it("respects limit option", async () => {
    const dir = mkdtempSync(join(tmpdir(), "refract-xml-test-"));
    const filePath = join(dir, "dump.xml");
    writeFileSync(filePath, SAMPLE_DUMP, "utf-8");

    const source = new XmlDumpRevisionSource(filePath);
    const revs: Array<{ revId: number }> = [];
    for await (const rev of source.revisions("Earth", { limit: 1 })) {
      revs.push(rev);
    }

    rmSync(dir, { recursive: true });
    expect(revs).toHaveLength(1);
    expect(revs[0].revId).toBe(10);
  });

  it("respects timestamp filtering", async () => {
    const dir = mkdtempSync(join(tmpdir(), "refract-xml-test-"));
    const filePath = join(dir, "dump.xml");
    writeFileSync(filePath, SAMPLE_DUMP, "utf-8");

    const source = new XmlDumpRevisionSource(filePath);
    const revs: Array<{ revId: number }> = [];
    for await (const rev of source.revisions("Earth", {
      start: new Date("2026-01-15T00:00:00Z"),
    })) {
      revs.push(rev);
    }

    rmSync(dir, { recursive: true });
    expect(revs).toHaveLength(1);
    expect(revs[0].revId).toBe(20);
  });

  it("handles XML entities in title and content", async () => {
    const dir = mkdtempSync(join(tmpdir(), "refract-xml-test-"));
    const filePath = join(dir, "dump.xml");
    writeFileSync(filePath, SAMPLE_ENTITIES, "utf-8");

    const source = new XmlDumpRevisionSource(filePath);
    const revs: Array<{ revId: number; pageTitle: string; content: string; comment: string }> = [];
    for await (const rev of source.revisions("Foo & Bar")) {
      revs.push(rev);
    }

    rmSync(dir, { recursive: true });

    expect(revs).toHaveLength(1);
    expect(revs[0].revId).toBe(40);
    expect(revs[0].content).toBe("Text with <tags> & entities.");
    expect(revs[0].comment).toBe("with & entities");
  });

  it("reads parent, editor, minor flag, size and withheld text", async () => {
    const dir = mkdtempSync(join(tmpdir(), "refract-xml-test-"));
    const filePath = join(dir, "dump.xml");
    writeFileSync(
      filePath,
      `<mediawiki>
  <page>
    <title>Kaja Kallas</title>
    <id>9</id>
    <revision>
      <id>100</id>
      <timestamp>2026-01-01T00:00:00Z</timestamp>
      <contributor><username>Erin</username><id>5</id></contributor>
      <comment>start &#x2014; draft</comment>
      <text bytes="12" xml:space="preserve">Café opened.</text>
    </revision>
    <revision>
      <id>101</id>
      <parentid>100</parentid>
      <timestamp>2026-01-02T00:00:00Z</timestamp>
      <contributor><ip>192.0.2.1</ip></contributor>
      <minor />
      <text bytes="30" deleted="deleted" />
    </revision>
  </page>
</mediawiki>`,
      "utf-8",
    );
    const source = new XmlDumpRevisionSource(filePath);
    const revs = [];
    for await (const rev of source.revisions("Kaja_Kallas")) revs.push(rev);
    rmSync(dir, { recursive: true });

    expect(revs[0]).toMatchObject({ revId: 100, user: "Erin", minor: false, size: 12, comment: "start — draft" });
    expect(revs[0].parentId).toBeUndefined();
    expect(revs[0].contentAvailable).toBeUndefined();
    // Deleted text is withheld, not an empty page.
    expect(revs[1]).toMatchObject({
      revId: 101,
      parentId: 100,
      user: "192.0.2.1",
      minor: true,
      contentAvailable: false,
    });
  });

  // /<contributor>[\s\S]*?<username>…/ and /<text\b([^>]*?)(\/?)>/ took
  // seconds on revisions like these: quadratic in the openers left unclosed.
  it("stays linear on a revision with many unclosed tags", async () => {
    const dir = mkdtempSync(join(tmpdir(), "refract-xml-test-"));
    const filePath = join(dir, "dump.xml");
    const junk = `<comment>${"<comment>".repeat(20_000)}${"<contributor>".repeat(20_000)}${"<text>".repeat(20_000)}`;
    writeFileSync(
      filePath,
      `<mediawiki><page><title>T</title><id>1</id><revision><id>5</id><timestamp>2026-01-01T00:00:00Z</timestamp>${junk}</revision></page>${"<page><revision>".repeat(20_000)}</mediawiki>`,
      "utf-8",
    );
    const source = new XmlDumpRevisionSource(filePath);
    const t0 = performance.now();
    const revs = [];
    for await (const rev of source.revisions("T")) revs.push(rev);
    const elapsed = performance.now() - t0;
    rmSync(dir, { recursive: true });
    expect(revs).toHaveLength(1);
    expect(revs[0].user).toBeUndefined();
    expect(revs[0].comment).toBe("");
    expect(revs[0].content).toBe("");
    expect(elapsed).toBeLessThan(500);
  });

  it("reads the file once for every page it serves", async () => {
    const dir = mkdtempSync(join(tmpdir(), "refract-xml-test-"));
    const filePath = join(dir, "dump.xml");
    writeFileSync(filePath, SAMPLE_DUMP, "utf-8");
    const source = new XmlDumpRevisionSource(filePath);
    for await (const _ of source.revisions("Earth")) {
      // drain
    }
    rmSync(dir, { recursive: true });
    const mars = [];
    for await (const rev of source.revisions("Mars")) mars.push(rev.revId);
    expect(mars).toEqual([30]);
  });
});

async function collect(revisions: AsyncIterable<Revision>): Promise<Revision[]> {
  const out: Revision[] = [];
  for await (const rev of revisions) out.push(rev);
  return out;
}

/** The text as UTF-8 bytes, `size` at a time, so tags and characters are cut wherever the size falls. */
async function* inPieces(text: string, size: number): AsyncGenerator<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  for (let i = 0; i < bytes.length; i += size) yield bytes.subarray(i, i + size);
}

/** What the in-memory reader gives for the same text: the reference the stream must match. */
async function readWhole(text: string, title: string, options?: Parameters<XmlDumpRevisionSource["revisions"]>[1]) {
  const dir = mkdtempSync(join(tmpdir(), "refract-xml-test-"));
  const filePath = join(dir, "dump.xml");
  writeFileSync(filePath, text, "utf-8");
  try {
    return await collect(new XmlDumpRevisionSource(filePath).revisions(title, options));
  } finally {
    rmSync(dir, { recursive: true });
  }
}

const SAMPLE_RICH = `<mediawiki xmlns="http://www.mediawiki.org/xml/export-0.11/">
  <siteinfo><sitename>Wikipedia</sitename></siteinfo>
  <page>
    <title>Zürich &amp; Genève</title>
    <ns>0</ns>
    <id>77</id>
    <revision>
      <id>100</id>
      <timestamp>2026-01-01T00:00:00Z</timestamp>
      <contributor><ip>203.0.113.7</ip></contributor>
      <text bytes="24" xml:space="preserve">Zürich — 東京 — &lt;ref&gt;x&lt;/ref&gt; 🙂</text>
    </revision>
    <revision>
      <id>101</id>
      <parentid>100</parentid>
      <timestamp>2026-02-01T00:00:00Z</timestamp>
      <contributor><username>Élodie</username><id>5</id></contributor>
      <minor/>
      <comment>a literal &lt;/page&gt; and &lt;revision&gt; in a summary</comment>
      <text bytes="40" xml:space="preserve">text naming &lt;/revision&gt; and &lt;/page&gt; and &lt;page&gt;</text>
    </revision>
    <revision>
      <id>102</id>
      <parentid>101</parentid>
      <timestamp>2026-03-01T00:00:00Z</timestamp>
      <contributor><username>Bob</username><id>6</id></contributor>
      <text bytes="0" deleted="deleted" />
    </revision>
  </page>
  <page>
    <title>Empty</title>
    <ns>0</ns>
    <id>78</id>
  </page>
</mediawiki>`;

describe("revisionsFromDumpStream", () => {
  it("reads what the in-memory reader reads, wherever the pieces are cut", async () => {
    const cases: [string, string][] = [
      [SAMPLE_DUMP, "Earth"],
      [SAMPLE_DUMP, "Mars"],
      [SAMPLE_ENTITIES, "Foo & Bar"],
      [SAMPLE_RICH, "Zürich & Genève"],
      [SAMPLE_RICH, "Empty"],
      [SAMPLE_RICH, "Not there"],
    ];
    for (const [text, title] of cases) {
      const whole = await readWhole(text, title);
      for (const size of [1, 2, 3, 5, 7, 11, 13, 64, 1000, 1_000_000]) {
        expect(await collect(revisionsFromDumpStream(inPieces(text, size), title)), `${title} in ${size}s`).toEqual(
          whole,
        );
      }
    }
    expect((await readWhole(SAMPLE_RICH, "Zürich & Genève")).map((r) => r.revId)).toEqual([100, 101, 102]);
  });

  it("applies the limit and the dates as the in-memory reader does", async () => {
    for (const options of [
      { limit: 1 },
      { limit: 2 },
      { start: new Date("2026-01-15T00:00:00Z") },
      { end: new Date("2026-02-15T00:00:00Z") },
      { start: new Date("2026-01-15T00:00:00Z"), end: new Date("2026-02-15T00:00:00Z"), limit: 5 },
    ]) {
      expect(await collect(revisionsFromDumpStream(inPieces(SAMPLE_RICH, 7), "Zürich & Genève", options))).toEqual(
        await readWhole(SAMPLE_RICH, "Zürich & Genève", options),
      );
    }
  });

  it("stops reading at the end of the page asked for", async () => {
    const page = (title: string, id: number) =>
      `<page><title>${title}</title><ns>0</ns><id>${id}</id><revision><id>${id}0</id><timestamp>2026-01-01T00:00:00Z</timestamp><text>${"x".repeat(500)}</text></revision></page>\n`;
    let pulled = 0;
    async function* pages(): AsyncGenerator<string> {
      for (let i = 1; i <= 10_000; i++) {
        pulled++;
        yield page(`Page ${i}`, i);
      }
    }

    expect((await collect(revisionsFromDumpStream(pages(), "Page 40"))).map((r) => r.revId)).toEqual([400]);
    expect(pulled).toBe(40);
  });

  it("passes over a page far larger than any piece without losing the one after it", async () => {
    const filler = `<revision><id>1</id><timestamp>2026-01-01T00:00:00Z</timestamp><text>${"lorem ipsum ".repeat(5000)}</text></revision>`;
    async function* dump(): AsyncGenerator<string> {
      yield "<mediawiki><page><title>Big</title><id>1</id>";
      for (let i = 0; i < 400; i++) yield filler;
      yield "</pa";
      yield "ge><pa";
      yield "ge><title>After</title><id>2</id><revi";
      yield "sion><id>20</id><timestamp>2026-01-02T00:00:00Z</timestamp><text>found</text></revision></page></mediawiki>";
    }

    const revisions = await collect(revisionsFromDumpStream(dump(), "After"));
    expect(revisions.map((r) => [r.revId, r.pageId, r.content])).toEqual([[20, 2, "found"]]);
  });
});

describe("XmlDumpRevisionSource on compressed files and streams", () => {
  function withFile<T>(name: string, bytes: Uint8Array | string, run: (path: string) => Promise<T>): Promise<T> {
    const dir = mkdtempSync(join(tmpdir(), "refract-xml-test-"));
    const filePath = join(dir, name);
    writeFileSync(filePath, bytes);
    return run(filePath).finally(() => rmSync(dir, { recursive: true }));
  }

  it("reads a .gz file, once for each page asked of it", async () => {
    await withFile("dump.xml.gz", gzipSync(SAMPLE_DUMP), async (path) => {
      const source = new XmlDumpRevisionSource(path);
      expect((await collect(source.revisions("Earth"))).map((r) => r.revId)).toEqual([10, 20]);
      expect((await collect(source.revisions("Mars"))).map((r) => r.revId)).toEqual([30]);
      expect(await collect(source.revisions("Earth"))).toEqual(await readWhole(SAMPLE_DUMP, "Earth"));
    });
  });

  const hasBzip2 = spawnSync("bzip2", ["--help"]).error === undefined;

  it.skipIf(!hasBzip2)("reads a .bz2 file through the system's bzip2", async () => {
    await withFile("dump.xml", SAMPLE_RICH, async (path) => {
      execFileSync("bzip2", ["-k", path]);
      const source = new XmlDumpRevisionSource(`${path}.bz2`);
      expect(await collect(source.revisions("Zürich & Genève"))).toEqual(
        await readWhole(SAMPLE_RICH, "Zürich & Genève"),
      );
      expect(await collect(source.revisions("Empty"))).toEqual([]);
    });
  });

  it.skipIf(!hasBzip2)("says so when a .bz2 file is not one", async () => {
    await withFile("broken.xml.bz2", "this is not bzip2 data", async (path) => {
      await expect(collect(new XmlDumpRevisionSource(path).revisions("Earth"))).rejects.toThrow(/bzip2 could not read/);
    });
  });

  it("names the command to pipe a format it does not decompress", async () => {
    await withFile("dump.xml.7z", "not really 7z", async (path) => {
      await expect(collect(new XmlDumpRevisionSource(path).revisions("Earth"))).rejects.toThrow(
        /7z x -so .*dump\.xml\.7z \| refract … --dump -/,
      );
    });
  });

  it("reads a stream of the dump's bytes for one page, and refuses a second", async () => {
    const source = new XmlDumpRevisionSource(inPieces(SAMPLE_DUMP, 9) as DumpChunks);
    expect((await collect(source.revisions("Mars"))).map((r) => r.revId)).toEqual([30]);
    await expect(collect(source.revisions("Earth"))).rejects.toThrow(/read once/);
  });

  it("fails on a file that is not there, compressed or not", async () => {
    for (const name of ["missing.xml", "missing.xml.gz", "missing.xml.bz2"]) {
      await expect(
        collect(new XmlDumpRevisionSource(join(tmpdir(), "refract-no-such-dir", name)).revisions("Earth")),
      ).rejects.toThrow(/ENOENT/);
    }
  });
});
