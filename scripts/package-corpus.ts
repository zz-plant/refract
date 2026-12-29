/**
 * Turns the events build-benchmark-corpus.sh wrote into a dataset people can download: the same events
 * as NDJSON, SQLite and Parquet, a README that covers the license and how to rebuild it, the manifest
 * and SHA256SUMS.
 *
 *   bun scripts/package-corpus.ts <output directory> [events directory]
 *
 * It reads benchmarks/ground-truth/ unless told otherwise, and stops if a file doesn't match the count
 * and SHA-256 in that directory's manifest.json, or if an edit summary still names an editor. It needs
 * no network. corpus.yml runs both scripts and puts the result in a draft release.
 */
import { createHash } from "node:crypto";
import { copyFileSync, createWriteStream, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  createEventIdentity,
  type EvidenceEvent,
  redactEditorIdentity,
  type SourceAttribution,
} from "@refract-org/evidence-graph";
import { sourceAttribution } from "@refract-org/ingestion";
import parquet from "parquetjs-lite";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

export interface CorpusPage {
  page: string;
  file: string;
  events: number;
  lastRevisionId: number;
  sha256: string;
}
export interface CorpusManifest {
  refractVersion: string;
  windowStart: string;
  generatedAt: string;
  depth: string;
  pages: CorpusPage[];
}
type CorpusEvent = EvidenceEvent & { eventId: string; attribution?: SourceAttribution };

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

/** The facts that quote an edit summary or a log comment, and what comes before the quote. The rest is page text. */
const QUOTED: Record<string, RegExp> = {
  revert_detected: /^/,
  protection_summary: /^/,
  hiding_reason: /^/,
  page_moved: /^.*? comment=/s,
  talk_page_correlated: /^.*? talk_comment=/s,
};

/** Whether an edit summary in this event still names an editor. */
function namesEditor({ deterministicFacts }: CorpusEvent): boolean {
  return (deterministicFacts ?? []).some(({ fact, detail }) => {
    if (!detail || !Object.hasOwn(QUOTED, fact)) return false;
    const quote = detail.replace(QUOTED[fact], "");
    // Redacting also tidies spaces, which names nobody.
    return redactEditorIdentity(quote).replace(/\s/g, "") !== quote.replace(/\s/g, "");
  });
}

/** A page's events, once its file is shown to be the one the manifest describes. */
export function readPage(text: string, page: CorpusPage): CorpusEvent[] {
  const hash = sha256(text);
  if (hash !== page.sha256) throw new Error(`${page.file}: SHA-256 is ${hash}, the manifest says ${page.sha256}`);
  const events = text
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as CorpusEvent);
  if (events.length !== page.events) {
    throw new Error(`${page.file}: ${events.length} events, the manifest says ${page.events}`);
  }
  const naming = events.find(namesEditor);
  if (naming) throw new Error(`${page.file}: the event at revision ${naming.toRevisionId} names an editor`);
  return events.map((event) => ({ ...event, eventId: event.eventId ?? createEventIdentity(event) }));
}

/** Every column of the Parquet and SQLite files. Lists and objects are kept as JSON text. */
export const COLUMNS = {
  page: "UTF8",
  event_id: "UTF8",
  event_type: "UTF8",
  from_revision_id: "INT64",
  to_revision_id: "INT64",
  timestamp: "UTF8",
  section: "UTF8",
  before: "UTF8",
  after: "UTF8",
  facts: "UTF8",
  key_terms: "UTF8",
  edit_magnitude: "UTF8",
  content_change: "UTF8",
  direction_signal: "UTF8",
  schema_version: "UTF8",
  source_url: "UTF8",
  history_url: "UTF8",
  license: "UTF8",
} as const;

export function toRow(page: string, event: CorpusEvent): Record<keyof typeof COLUMNS, string | number> {
  const credit = event.attribution ?? sourceAttribution(page);
  return {
    page,
    event_id: event.eventId,
    event_type: event.eventType,
    from_revision_id: event.fromRevisionId,
    to_revision_id: event.toRevisionId,
    timestamp: event.timestamp,
    section: event.section ?? "",
    before: event.before ?? "",
    after: event.after ?? "",
    facts: JSON.stringify(event.deterministicFacts ?? []),
    key_terms: JSON.stringify(event.keyTerms ?? []),
    edit_magnitude: event.editMagnitude ?? "",
    content_change: event.contentChange ?? "",
    direction_signal: event.directionSignal ?? "",
    schema_version: event.schemaVersion ?? "",
    source_url: credit.url ?? "",
    history_url: credit.historyUrl ?? "",
    license: credit.license ?? "",
  };
}

/** The dataset's README. The block at the top is what Hugging Face reads from a dataset's card. */
export function datasetCard(manifest: CorpusManifest): string {
  const total = manifest.pages.reduce((sum, { events }) => sum + events, 0);
  const rows = manifest.pages.map(({ page, events, lastRevisionId }) => {
    const { url, historyUrl } = sourceAttribution(page);
    return `| [${page}](${url}) | [contributors](${historyUrl}) | ${events.toLocaleString("en-US")} | ${lastRevisionId} |`;
  });
  const [first] = manifest.pages;
  return `---
license: cc-by-sa-4.0
language: en
pretty_name: Refract event corpus
tags: [wikipedia, revision-history, provenance, temporal]
configs:
  - config_name: default
    data_files: events.parquet
---

# Refract event corpus

What changed on ${manifest.pages.length} English Wikipedia pages from ${manifest.windowStart.slice(0, 10)}, edit by edit: ${total.toLocaleString("en-US")} events for sentences, citations, sections, links, categories, templates and reverts. Each has the text before and after, and the two revisions it lies between. [Refract](https://github.com/zz-plant/refract) ${manifest.refractVersion} made them from the pages' public history, with no AI model.

## Files

| File | What it holds |
|---|---|
| \`events.parquet\` | Every event in one table, for pandas, DuckDB, Polars or Hugging Face |
| \`events.sqlite\` | The same table, \`events\`, for SQLite |
| \`events/*.jsonl\` | One file a page, exactly as Refract printed it |
| \`manifest.json\` | The Refract version, each page's last revision, and each file's event count and SHA-256 |
| \`SHA256SUMS\` | Checksums of everything else here |

\`\`\`python
import duckdb
duckdb.sql("SELECT page, event_type, count(*) AS n FROM 'events.parquet' GROUP BY ALL ORDER BY n DESC").show()
\`\`\`

In the table, \`facts\` and \`key_terms\` are JSON text. The [schema](https://zz-plant.github.io/refract/schema/) and the [event types](https://zz-plant.github.io/refract/events/) are in Refract's documentation.

## Pages

| Page | Written by | Events | Last revision |
|---|---|---|---|
${rows.join("\n")}

## Rebuild it

The same version over the same revisions prints the same bytes. For ${first.page}:

\`\`\`bash
npx @refract-org/cli@${manifest.refractVersion} analyze "${first.page}" --depth ${manifest.depth} --json \\
  --since ${manifest.windowStart} --to ${first.lastRevisionId} | sha256sum
# ${first.sha256}
\`\`\`

The other pages' revisions and hashes are in \`manifest.json\`. A rebuild won't match if Wikipedia's administrators have since hidden or deleted one of the revisions.

## License

The page text is by Wikipedia's contributors, under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), and so is this dataset. If you share it, or anything made from its text:

- credit the contributors, which a link to the page or its history does. Every row has both, as \`source_url\` and \`history_url\`;
- link the license, and say what you changed;
- put your version under the same license.

Refract itself is under AGPL-3.0, which doesn't apply to this data.

## Before you use it

- The text is what editors wrote at the time. Some of it is vandalism, or false, and was soon undone. Some is about living people.
- Links to editors' names and addresses in edit summaries are replaced with \`[editor]\`. A name typed into ordinary text isn't caught.
- An event says that text changed. It doesn't say who changed it, or whether the change was right.
- Ten busy pages over a few months aren't a sample of Wikipedia.
`;
}

async function writeParquet(path: string, rows: Iterable<Record<string, string | number>>): Promise<void> {
  const schema = new parquet.ParquetSchema(
    Object.fromEntries(Object.entries(COLUMNS).map(([name, type]) => [name, { type, compression: "GZIP" }])),
  );
  const out = createWriteStream(path);
  const finished = new Promise<void>((done, failed) => out.on("finish", done).on("error", failed));
  const writer = await parquet.ParquetWriter.openStream(schema, out);
  for (const row of rows) await writer.appendRow(row);
  await writer.close();
  out.end();
  await finished;
}

function writeSqlite(path: string, rows: Iterable<Record<string, string | number>>): void {
  const names = Object.keys(COLUMNS);
  const db = new DatabaseSync(path);
  const columns = Object.entries(COLUMNS).map(([name, type]) => `"${name}" ${type === "INT64" ? "INTEGER" : "TEXT"}`);
  db.exec(`CREATE TABLE events (${columns.join(", ")})`);
  const insert = db.prepare(`INSERT INTO events VALUES (${names.map(() => "?").join(", ")})`);
  db.exec("BEGIN");
  for (const row of rows) insert.run(...names.map((name) => row[name]));
  db.exec("COMMIT");
  db.exec("CREATE INDEX events_page_type ON events (page, event_type)");
  db.close();
}

export async function packageCorpus(outDir: string, eventsDir: string): Promise<{ events: number }> {
  const manifestPath = join(eventsDir, "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as CorpusManifest;
  mkdirSync(join(outDir, "events"), { recursive: true });
  if (readdirSync(outDir).length > 1 || readdirSync(join(outDir, "events")).length > 0) {
    throw new Error(`${outDir} isn't empty`);
  }

  const rows: Array<Record<string, string | number>> = [];
  for (const page of manifest.pages) {
    const events = readPage(readFileSync(join(eventsDir, page.file), "utf8"), page);
    copyFileSync(join(eventsDir, page.file), join(outDir, "events", page.file));
    for (const event of events) rows.push(toRow(page.page, event));
  }
  writeSqlite(join(outDir, "events.sqlite"), rows);
  await writeParquet(join(outDir, "events.parquet"), rows);
  copyFileSync(manifestPath, join(outDir, "manifest.json"));
  writeFileSync(join(outDir, "README.md"), datasetCard(manifest));

  const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(outDir.length + 1)
        .replaceAll("\\", "/"),
    )
    .sort();
  writeFileSync(
    join(outDir, "SHA256SUMS"),
    files.map((file) => `${sha256(readFileSync(join(outDir, file)))}  ${file}\n`).join(""),
  );
  return { events: rows.length };
}

if (import.meta.main) {
  const [out, from = join(ROOT, "benchmarks/ground-truth")] = process.argv.slice(2);
  if (!out) {
    console.error("Usage: bun scripts/package-corpus.ts <output directory> [events directory]");
    process.exit(2);
  }
  const { events } = await packageCorpus(resolve(out), resolve(from));
  console.log(`${events} events written to ${out}`);
}
