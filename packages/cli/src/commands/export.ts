import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { RevisionStreamCheckpoint, RevisionStreamOptions } from "@refract-org/analyzers";
import { annotateEvents, createRevisionEventStepper } from "@refract-org/analyzers";
import type {
  AnalyzerConfig,
  EvidenceEvent,
  PolicySignal,
  Report,
  Revision,
  SourceAttribution,
} from "@refract-org/evidence-graph";
import {
  createEventIdentity,
  createReplayManifest,
  createVerificationBundle,
  EVENT_SCHEMA_VERSION,
  signVerificationBundle,
} from "@refract-org/evidence-graph";
import type { AuthConfig } from "@refract-org/ingestion";
import { withAttribution } from "../attribution.js";
import { renderHtmlReport } from "../html-renderer.js";
import { loadPersistence, sqliteRuntimeRequirement, supportsSqlite } from "../sqlite-runtime.js";
import { REFRACT_VERSION } from "../version.js";
import { runAnalyze } from "./analyze.js";
import { DEFAULT_BATCH_CONCURRENCY, forEachPage } from "./batch.js";
import type { RevisionSourceSpec } from "./revision-source.js";

interface EvidenceBundle {
  format: "refract-evidence-bundle/v1";
  generatedAt: string;
  pageTitle: string;
  revisionRange: { from: number; to: number };
  attribution?: SourceAttribution;
  inputRevisions: Revision[];
  outputEvents: EvidenceEvent[];
  bundleHash: string;
}

export interface BatchExportOptions {
  apiUrl?: string;
  auth?: AuthConfig;
  config?: AnalyzerConfig;
  since?: string;
  concurrency?: number;
  /** Read revisions from a dump or the Wayback Machine instead of the API. */
  source?: RevisionSourceSpec;
  /** Where each NDJSON line goes; stdout by default. */
  write?: (line: string) => void;
}

/**
 * Analyze each page in `titles` and write its events as NDJSON, one event per
 * line with `pageTitle` and `pageId` added, in the order the titles were
 * given. Each event's `eventId` is the one a single-page export gives it.
 * A page that fails is reported on stderr and skipped; resolves with how many
 * failed.
 */
export async function runBatchExport(
  titles: readonly string[],
  options: BatchExportOptions = {},
): Promise<{ failed: number; events: number }> {
  const write = options.write ?? ((line: string) => console.log(line));
  let total = 0;
  const { failed } = await forEachPage(
    titles,
    options.concurrency ?? DEFAULT_BATCH_CONCURRENCY,
    (title) =>
      runAnalyze(
        title,
        "detailed",
        undefined,
        undefined,
        options.since,
        false,
        options.apiUrl,
        undefined,
        undefined,
        options.auth,
        options.config,
        { source: options.source },
      ),
    (outcome, index) => {
      const position = `[${index + 1}/${titles.length}]`;
      if (outcome.error !== undefined || !outcome.result) {
        console.error(`${position} ${outcome.title}: failed: ${outcome.error}`);
        return;
      }
      const { events, revisions, attribution } = outcome.result;
      const pageTitle = revisions[0]?.pageTitle ?? outcome.title;
      const pageId = revisions[0]?.pageId;
      for (const event of events) {
        write(
          JSON.stringify({
            pageTitle,
            ...(pageId !== undefined ? { pageId } : {}),
            ...withAttribution(event, attribution),
            eventId: event.eventId ?? createEventIdentity(event),
          }),
        );
      }
      total += events.length;
      console.error(`${position} ${outcome.title}: ${events.length} events from ${revisions.length} revisions`);
    },
  );
  console.error(`Exported ${total} events from ${titles.length - failed} of ${titles.length} pages.`);
  return { failed, events: total };
}

/**
 * Stream revisions directly into annotated NDJSON lines in bounded memory,
 * without buffering the full revision history or event list. Returns total
 * revisions read, events written, and the final resumable checkpoint. Give
 * `attribution` (from `sourceAttribution`) to put the credit on each line.
 */
export async function streamExportNdjson(
  revisions: AsyncIterable<Revision> | Iterable<Revision>,
  options: RevisionStreamOptions & { write?: (line: string) => void; attribution?: SourceAttribution } = {},
): Promise<{ revisions: number; events: number; checkpoint: RevisionStreamCheckpoint | null }> {
  const { write = (line: string) => console.log(line), attribution, ...streamOptions } = options;
  const stepper = createRevisionEventStepper(streamOptions);
  let revisionCount = 0;
  let eventCount = 0;

  for await (const rev of revisions) {
    revisionCount++;
    const pairEvents = stepper.step(rev);
    if (pairEvents.length === 0) continue;
    annotateEvents(pairEvents);
    for (const event of pairEvents) {
      write(
        JSON.stringify({
          ...withAttribution(event, attribution),
          eventId: event.eventId ?? createEventIdentity(event),
        }),
      );
      eventCount++;
    }
  }

  return { revisions: revisionCount, events: eventCount, checkpoint: stepper.checkpoint() };
}

export async function runExport(
  pageTitle: string,
  format: string,
  apiUrl?: string,
  bundle?: boolean,
  auth?: AuthConfig,
  manifest?: boolean,
  config?: AnalyzerConfig,
  flatten?: boolean,
  proof?: boolean,
  fromRev?: number,
  toRev?: number,
  since?: string,
  source?: RevisionSourceSpec,
  signKeyPath?: string,
): Promise<void> {
  if (signKeyPath && !proof) throw new Error("--sign-key signs a verification bundle; use it with --proof.");
  // Read the key before analyzing, so a missing or wrong key fails fast.
  const signKey = signKeyPath ? readFileSync(signKeyPath, "utf-8") : undefined;
  if (proof) {
    const { events, revisions, attribution } = await runAnalyze(
      pageTitle,
      "detailed",
      fromRev,
      toRev,
      since,
      false,
      apiUrl,
      undefined,
      undefined,
      auth,
      config,
      { source },
    );
    const unsigned = {
      ...createVerificationBundle({
        pageTitle,
        analyzerVersions: { refract: REFRACT_VERSION },
        revisions,
        events,
      }),
      ...(attribution ? { attribution } : {}),
    };
    const proofBundle = signKey ? signVerificationBundle(unsigned, signKey) : unsigned;
    console.log(JSON.stringify(proofBundle, null, 2));
    return;
  }

  if (bundle) {
    const { events, revisions, attribution } = await runAnalyze(
      pageTitle,
      "detailed",
      fromRev,
      toRev,
      since,
      false,
      apiUrl,
      undefined,
      undefined,
      auth,
      config,
      { source },
    );
    const bundleData = buildBundle(pageTitle, events, revisions, attribution);
    console.log(JSON.stringify(bundleData, null, 2));
    return;
  }

  if (manifest) {
    const { events, revisions } = await runAnalyze(
      pageTitle,
      "detailed",
      fromRev,
      toRev,
      since,
      false,
      apiUrl,
      undefined,
      undefined,
      auth,
      config,
      { source },
    );
    const manifestData = createReplayManifest({
      pageTitle,
      analyzerVersions: { refract: REFRACT_VERSION },
      revisions,
      events,
    });
    console.log(JSON.stringify(manifestData, null, 2));
    return;
  }

  const streamNdjson = format === "ndjson";
  let wroteNdjson = false;
  const writeNdjson = (event: EvidenceEvent, attr?: SourceAttribution): void => {
    wroteNdjson = true;
    console.log(
      JSON.stringify({
        ...withAttribution(event, attr),
        eventId: event.eventId ?? createEventIdentity(event),
      }),
    );
  };
  const { events, revisions, attribution } = await runAnalyze(
    pageTitle,
    "detailed",
    fromRev,
    toRev,
    since,
    false,
    apiUrl,
    undefined,
    undefined,
    auth,
    config,
    { source, ...(streamNdjson ? { onEvent: writeNdjson } : {}) },
  );

  if (streamNdjson) {
    // A test double or another implementation may return events without using
    // the callback; write those too, once each.
    if (!wroteNdjson) for (const event of events) writeNdjson(event, attribution);
    // stderr, not stdout: stdout is the export. Printed there, this line became
    // a malformed first record of every empty NDJSON file redirected to disk.
    if (!wroteNdjson) console.error("No events to export.");
    return;
  }

  if (format === "html") {
    process.stdout.write(renderHtmlReport(pageTitle, events, revisions, false, undefined, attribution));
    return;
  }

  if (events.length === 0) {
    // stderr, not stdout: stdout is the export. Printed there, this line became
    // a malformed first record of every empty NDJSON file redirected to disk.
    console.error("No events to export.");
    return;
  }

  if (format === "json") {
    const report = { ...buildReport(pageTitle, events, revisions), ...(attribution ? { attribution } : {}) };
    console.log(JSON.stringify(report, null, 2));
  } else if (format === "csv") {
    console.log(flatten ? toFlatCSV(events, attribution) : toCSV(events, attribution));
  } else if (format === "sqlite") {
    if (!supportsSqlite()) {
      throw new Error(`--format sqlite ${sqliteRuntimeRequirement()}.`);
    }
    const { mkdtempSync, readFileSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = mkdtempSync(join(tmpdir(), "refract-sqlite-"));
    try {
      const { Persistence } = await loadPersistence();
      const db = new Persistence({ dbPath: join(dir, "events.db") });
      db.insertEvents(
        pageTitle,
        events.map((e) => ({
          ...withAttribution(e, attribution),
          eventId: e.eventId ?? createEventIdentity(e),
        })),
      );
      db.close();
      process.stdout.write(readFileSync(join(dir, "events.db")));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    return;
  } else if (format === "parquet") {
    // biome-ignore lint/suspicious/noExplicitAny: CJS interop — parquetjs-lite has no types
    const pkg: any = await import("parquetjs-lite");
    const mod = pkg.default ?? pkg;
    const { ParquetWriter, ParquetSchema } = mod;

    const rows = events.map((e) => toFlatRow(e, attribution));
    const fields = Object.keys(rows[0] ?? {});
    const schemaFields: Record<string, { type: string }> = {};
    for (const field of fields) {
      const val = rows[0]?.[field];
      if (typeof val === "number") {
        schemaFields[field] = { type: "INT64" };
      } else if (typeof val === "boolean") {
        schemaFields[field] = { type: "BOOLEAN" };
      } else {
        schemaFields[field] = { type: "UTF8" };
      }
    }

    const schema = new ParquetSchema(schemaFields);
    const writer = await ParquetWriter.openStream(schema, process.stdout);
    for (const row of rows) {
      await writer.appendRow(row);
    }
    await writer.close();
    return;
  } else {
    console.log(
      JSON.stringify(
        events.map((e) => withAttribution(e, attribution)),
        null,
        2,
      ),
    );
  }
}

function buildBundle(
  pageTitle: string,
  events: EvidenceEvent[],
  revisions: Revision[],
  attribution?: SourceAttribution,
): EvidenceBundle {
  const from = revisions[0]?.revId ?? 0;
  const to = revisions[revisions.length - 1]?.revId ?? 0;

  const taggedEvents = events.map((e) => ({
    ...e,
    eventId: e.eventId ?? createEventIdentity(e),
  }));

  const bundle = {
    format: "refract-evidence-bundle/v1" as const,
    generatedAt: new Date().toISOString(),
    pageTitle,
    revisionRange: { from, to },
    ...(attribution ? { attribution } : {}),
    inputRevisions: revisions,
    outputEvents: taggedEvents,
  };

  const bundleHash = createHash("sha256").update(JSON.stringify(bundle)).digest("hex");

  return { ...bundle, bundleHash };
}

function buildReport(pageTitle: string, events: EvidenceEvent[], revisions: Revision[]): Report {
  // The range and revision counts describe the revisions analyzed. Deriving them
  // from events reported the event count as a revision count, and a range that
  // started at the first revision to *receive* an event.
  const revIds = revisions.map((r) => r.revId);
  let earliest = "";
  let latest = "";
  let observedCount = 0;
  let policyCount = 0;
  let modelCount = 0;

  for (const r of revisions) {
    if (!earliest || r.timestamp < earliest) earliest = r.timestamp;
    if (!latest || r.timestamp > latest) latest = r.timestamp;
  }

  for (const e of events) {
    observedCount++;
    if (e.layer === "policy_coded") policyCount++;
    if (e.modelInterpretation != null) modelCount++;
  }

  const layers: Report["layers"] = [
    { label: "observed", description: "Deterministic", events: observedCount, reproducible: true },
  ];
  if (policyCount > 0) {
    layers.push({
      label: "policy_coded",
      description: "Wikipedia policy signals",
      events: policyCount,
      reproducible: true,
    });
  }
  if (modelCount > 0) {
    layers.push({
      label: "model_interpretation",
      description: "Model-assisted semantic interpretation",
      events: modelCount,
      reproducible: false,
    });
  }

  const hasModel = modelCount > 0;

  return {
    pageTitle,
    pageId: revisions[0]?.pageId ?? 0,
    analyzedRevisionRange: {
      from: revIds.length > 0 ? Math.min(...revIds) : 0,
      to: revIds.length > 0 ? Math.max(...revIds) : 0,
    },
    generatedAt: new Date().toISOString(),
    depth: "detailed",
    layers,
    timeline: {
      totalRevisions: revisions.length,
      analyzedRevisions: revisions.length,
      dateRange: {
        start: earliest,
        end: latest,
      },
      events: events.map((e) => ({
        revisionId: e.toRevisionId,
        timestamp: e.timestamp,
        eventType: e.eventType,
        summary: e.deterministicFacts.map((f) => f.fact).join("; "),
        layer: e.modelInterpretation ? "model_interpretation" : e.layer,
      })),
    },
    claims: [],
    sources: [],
    policySignals: extractPolicySignals(events),
    caveats: hasModel
      ? ["Model-assisted interpretation applied — confidence scores are per-event and may vary between runs."]
      : ["Deterministic analysis only; no bounded labels applied."],
    phase: "Phase 1b",
  };
}

function extractPolicySignals(events: EvidenceEvent[]): PolicySignal[] {
  const signalMap = new Map<string, PolicySignal>();
  const sortedEvents = [...events].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  for (const event of sortedEvents) {
    if (event.layer !== "policy_coded") continue;
    const signalFact = event.deterministicFacts.find((f) => f.fact === "policy_signal");
    if (!signalFact?.detail) continue;

    const parts = signalFact.detail.split(" ");
    const dimMatch = parts.find((p) => p.startsWith("dimension="));
    const sigMatch = parts.find((p) => p.startsWith("signal="));
    if (!dimMatch || !sigMatch) continue;

    const dimension = dimMatch.slice("dimension=".length);
    const signal = sigMatch.slice("signal=".length);
    const key = `${dimension}:${signal}`;

    const existing = signalMap.get(key);
    if (existing) {
      existing.lastSeenRevisionId = event.toRevisionId;
      existing.active = true;
    } else {
      signalMap.set(key, {
        dimension,
        signal,
        firstSeenRevisionId: event.toRevisionId,
        active: true,
      });
    }
  }

  return [...signalMap.values()];
}

/** The credit's columns, last so that a reader that counts columns finds the others where they were. */
function attributionCells(attribution: SourceAttribution | undefined): string[] {
  return [
    csvEscape(attribution?.pageTitle ?? ""),
    csvEscape(attribution?.url ?? ""),
    csvEscape(attribution?.license ?? ""),
    csvEscape(attribution?.licenseUrl ?? ""),
  ];
}

function toCSV(events: EvidenceEvent[], attribution?: SourceAttribution): string {
  const header =
    "timestamp,eventType,fromRevisionId,toRevisionId,section,before,after,facts,pageTitle,sourceUrl,license,licenseUrl";
  const credit = attributionCells(attribution);
  const rows = events.map((e) => {
    const facts = e.deterministicFacts.map((f) => f.fact + (f.detail ? `:${f.detail}` : "")).join("; ");
    return [
      e.timestamp,
      e.eventType,
      e.fromRevisionId,
      e.toRevisionId,
      csvEscape(e.section),
      csvEscape(e.before.slice(0, 200)),
      csvEscape(e.after.slice(0, 200)),
      csvEscape(facts),
      ...credit,
    ].join(",");
  });
  return [header, ...rows].join("\n");
}

function toFlatRow(e: EvidenceEvent, attribution?: SourceAttribution): Record<string, string | number> {
  const fact = e.deterministicFacts[0];
  return {
    timestamp: e.timestamp,
    event_type: e.eventType,
    from_revision_id: e.fromRevisionId,
    to_revision_id: e.toRevisionId,
    section: e.section,
    event_id: e.eventId ?? createEventIdentity(e),
    schema_version: e.schemaVersion ?? EVENT_SCHEMA_VERSION,
    layer: e.layer,
    fact: fact?.fact ?? "",
    fact_detail: fact?.detail ?? "",
    analyzer_name: fact?.provenance?.analyzer ?? "",
    analyzer_version: fact?.provenance?.version ?? "",
    input_hashes: JSON.stringify(fact?.provenance?.inputHashes ?? []),
    parameters_json: JSON.stringify(fact?.provenance?.parameters ?? {}),
    page_title: attribution?.pageTitle ?? "",
    source_url: attribution?.url ?? "",
    license: attribution?.license ?? "",
    license_url: attribution?.licenseUrl ?? "",
  };
}

function toFlatCSV(events: EvidenceEvent[], attribution?: SourceAttribution): string {
  const header = [
    "timestamp",
    "event_type",
    "from_revision_id",
    "to_revision_id",
    "section",
    "event_id",
    "schema_version",
    "layer",
    "fact",
    "fact_detail",
    "analyzer_name",
    "analyzer_version",
    "input_hashes",
    "parameters_json",
    "page_title",
    "source_url",
    "license",
    "license_url",
  ].join(",");

  const rows = events.map((e) => {
    const r = toFlatRow(e, attribution);
    return [
      r.timestamp,
      r.event_type,
      r.from_revision_id,
      r.to_revision_id,
      csvEscape(String(r.section)),
      r.event_id,
      r.schema_version,
      r.layer,
      csvEscape(String(r.fact)),
      csvEscape(String(r.fact_detail)),
      r.analyzer_name,
      r.analyzer_version,
      csvEscape(String(r.input_hashes)),
      csvEscape(String(r.parameters_json)),
      csvEscape(String(r.page_title)),
      csvEscape(String(r.source_url)),
      csvEscape(String(r.license)),
      csvEscape(String(r.license_url)),
    ].join(",");
  });

  return [header, ...rows].join("\n");
}

function csvEscape(val: string): string {
  if (val.includes(",") || val.includes('"') || val.includes("\n")) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}
