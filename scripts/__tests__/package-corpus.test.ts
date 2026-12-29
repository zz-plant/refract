import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { EvidenceEvent } from "@refract-org/evidence-graph";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { COLUMNS, type CorpusManifest, datasetCard, packageCorpus, readPage, toRow } from "../package-corpus.js";

const sha256 = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");

function event(overrides: Partial<EvidenceEvent> = {}): EvidenceEvent {
  return {
    eventType: "sentence_modified",
    fromRevisionId: 10,
    toRevisionId: 11,
    section: "(lead)",
    before: "Open until six.",
    after: 'Open until "eight".\nEvery day.',
    deterministicFacts: [{ fact: "sentence_modified", detail: "similarity=0.9" }],
    layer: "observed",
    timestamp: "2026-06-01T00:00:00Z",
    ...overrides,
  };
}
const lines = (events: EvidenceEvent[]) => events.map((e) => `${JSON.stringify(e)}\n`).join("");
const page = (name: string, text: string, events: number) => ({
  page: name,
  file: `${name.replaceAll(" ", "_")}.jsonl`,
  events,
  lastRevisionId: 11,
  sha256: sha256(text),
});
const manifest = (pages: CorpusManifest["pages"]): CorpusManifest => ({
  refractVersion: "9.8.7",
  windowStart: "2026-05-29T00:00:00Z",
  generatedAt: "2026-12-29T00:00:00Z",
  depth: "detailed",
  pages,
});

describe("readPage", () => {
  const text = lines([event()]);

  it("gives every event an ID, keeping one it has", () => {
    const [made] = readPage(text, page("Library", text, 1));
    expect(made.eventId).toMatch(/^[0-9a-f]{16}$/);
    const withId = lines([event({ eventId: "abc" })]);
    expect(readPage(withId, page("Library", withId, 1))[0].eventId).toBe("abc");
  });

  it("refuses a file the manifest doesn't describe", () => {
    expect(() => readPage(`${text}\n`, page("Library", text, 1))).toThrow(/SHA-256/);
    expect(() => readPage(text, page("Library", text, 2))).toThrow(/1 events, the manifest says 2/);
  });

  it("refuses an event that names an editor", () => {
    const naming = lines([
      event({
        deterministicFacts: [
          { fact: "revert_detected", detail: "Undid revision 5 by [[Special:Contributions/Example|Example]]" },
        ],
      }),
    ]);
    expect(() => readPage(naming, page("Library", naming, 1))).toThrow(/revision 11 names an editor/);
    const redacted = lines([
      event({ deterministicFacts: [{ fact: "revert_detected", detail: "Undid revision 5 by [editor]" }] }),
    ]);
    expect(readPage(redacted, page("Library", redacted, 1))).toHaveLength(1);
  });

  it.each([
    ["page_moved", "from=Mill to=Old mill comment=undo version 5 by Example"],
    ["talk_page_correlated", "time_delta_hours=2 talk_comment=thanks [[User talk:Example|Example]]"],
    ["protection_summary", "asked for by [[User:Example]]"],
    ["hiding_reason", "asked for by [[User:Example]]"],
  ])("refuses a %s that names an editor", (fact, detail) => {
    const naming = lines([event({ deterministicFacts: [{ fact, detail }] })]);
    expect(() => readPage(naming, page("Library", naming, 1))).toThrow(/names an editor/);
  });

  // The first run of corpus.yml stopped at an event like these.
  it.each([
    ["citation_anchor", "The mill  opened in 1901 , and was rebuilt"],
    ["citation_anchor", "It runs version 5 by Acme"],
    ["citation_source", "domain=example.org url=https://example.org/10.1.1.527"],
    ["template_parameter_changed", "template=Infobox param=type old=water mill  new=mill "],
    ["revert_detected", "Undid revision 5 by [editor]  : no source"],
  ])("accepts page text and spacing in a %s", (fact, detail) => {
    const fine = lines([event({ deterministicFacts: [{ fact, detail }] })]);
    expect(readPage(fine, page("Library", fine, 1))).toHaveLength(1);
  });
});

describe("packageCorpus", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "refract-corpus-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("writes the same events as NDJSON, SQLite and Parquet, with checksums that match", async () => {
    const from = join(dir, "in");
    const out = join(dir, "out");
    mkdirSync(from);
    const library = lines([event(), event({ toRevisionId: 12, eventType: "citation_added" })]);
    const mill = lines([event({ section: "History" })]);
    writeFileSync(join(from, "Library.jsonl"), library);
    writeFileSync(join(from, "Old_mill.jsonl"), mill);
    writeFileSync(
      join(from, "manifest.json"),
      JSON.stringify(manifest([page("Library", library, 2), page("Old mill", mill, 1)])),
    );

    expect(await packageCorpus(out, from)).toEqual({ events: 3 });

    expect(readFileSync(join(out, "events/Library.jsonl"), "utf8")).toBe(library);
    const db = new DatabaseSync(join(out, "events.sqlite"), { readOnly: true });
    const rows = db.prepare("SELECT * FROM events ORDER BY page, to_revision_id").all();
    db.close();
    expect(rows.map((row) => [row.page, row.event_type, row.to_revision_id])).toEqual([
      ["Library", "sentence_modified", 11],
      ["Library", "citation_added", 12],
      ["Old mill", "sentence_modified", 11],
    ]);
    expect(rows[0]).toEqual(toRow("Library", readPage(library, page("Library", library, 2))[0]));
    expect(Object.keys(rows[0])).toEqual(Object.keys(COLUMNS));

    const parquet = readFileSync(join(out, "events.parquet"));
    expect(parquet.subarray(0, 4).toString()).toBe("PAR1");
    expect(parquet.subarray(-4).toString()).toBe("PAR1");

    const sums = readFileSync(join(out, "SHA256SUMS"), "utf8").trim().split("\n");
    expect(sums.map((line) => line.slice(66))).toEqual([
      "README.md",
      "events.parquet",
      "events.sqlite",
      "events/Library.jsonl",
      "events/Old_mill.jsonl",
      "manifest.json",
    ]);
    for (const line of sums) expect(sha256(readFileSync(join(out, line.slice(66))))).toBe(line.slice(0, 64));

    await expect(packageCorpus(out, from)).rejects.toThrow(/isn't empty/);
  });
});

describe("datasetCard", () => {
  it("says how to rebuild a page, who wrote it and what the license asks", () => {
    const card = datasetCard(manifest([page("Old mill", "x", 1200)]));
    expect(card).toContain("license: cc-by-sa-4.0");
    expect(card).toContain('npx @refract-org/cli@9.8.7 analyze "Old mill" --depth detailed --json');
    expect(card).toContain(`--since 2026-05-29T00:00:00Z --to 11 | sha256sum\n# ${sha256("x")}`);
    expect(card).toContain("title=Old+mill&action=history");
    expect(card).toContain("| 1,200 | 11 |");
    expect(card).toContain("put your version under the same license");
  });
});
