/**
 * JSON Schema files for the contracts other languages and tools read: events,
 * bundles, manifests, run receipts and review reports. The files are generated
 * from the definitions below so the shared pieces stay identical across them.
 *
 *   bun scripts/json-schema.ts            # write packages/evidence-graph/schemas/*.json
 *   bun scripts/json-schema.ts --check    # fail when a file is stale or an example does not validate
 *
 * The TypeScript types are the source of truth; this script mirrors them and
 * validates the captured examples against the result. It runs after `bun run
 * build` because it reads EVENT_TYPES from the built package.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { EVENT_SCHEMA_VERSION, EVENT_TYPES } from "../packages/evidence-graph/dist/src/index.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT_DIR = join(ROOT, "packages/evidence-graph/schemas");
const SCHEMA_BASE = "https://zz-plant.github.io/refract/schemas/";
const DRAFT = "https://json-schema.org/draft/2020-12/schema";
const check = process.argv.includes("--check");

type Schema = Record<string, unknown>;
const ref = (name: string): Schema => ({ $ref: `#/$defs/${name}` });
const arrayOf = (items: Schema): Schema => ({ type: "array", items });
const nullable = (schema: Schema): Schema => ({ anyOf: [schema, { type: "null" }] });

const actorClass = { type: "string", enum: ["registered", "ip", "temporary", "bot"] };
const accountAge = { type: "string", enum: ["under_a_day", "under_a_week", "under_a_month", "older"] };

const defs: Record<string, Schema> = {
  Revision: {
    type: "object",
    required: ["revId", "pageId", "pageTitle", "timestamp", "comment", "content", "size", "minor"],
    properties: {
      revId: { type: "integer" },
      parentId: { type: "integer" },
      contentAvailable: { type: "boolean" },
      hidden: arrayOf({ type: "string", enum: ["text", "summary", "editor"] }),
      pageId: { type: "integer" },
      pageTitle: { type: "string" },
      timestamp: { type: "string" },
      user: { type: "string" },
      comment: { type: "string" },
      content: { type: "string" },
      size: { type: "integer" },
      minor: { type: "boolean" },
      actorClass,
      accountAge,
    },
  },
  SourceAttribution: {
    type: "object",
    required: ["pageTitle", "notice"],
    properties: {
      pageTitle: { type: "string" },
      url: { type: "string" },
      historyUrl: { type: "string" },
      license: { type: "string" },
      licenseUrl: { type: "string" },
      notice: { type: "string" },
    },
  },
  FactProvenance: {
    type: "object",
    required: ["analyzer", "version", "inputHashes"],
    properties: {
      analyzer: { type: "string" },
      version: { type: "string" },
      inputHashes: arrayOf({ type: "string" }),
      parameters: { type: "object", additionalProperties: { type: ["string", "number", "boolean"] } },
      merkleRoot: { type: "string" },
      parameterFootprint: { type: "object" },
      sourceSnapshotHash: { type: "string" },
      effectiveAt: { type: "string" },
      sourceSpan: { type: "string" },
    },
  },
  DeterministicFact: {
    type: "object",
    required: ["fact"],
    properties: {
      fact: { type: "string" },
      detail: { type: "string" },
      provenance: ref("FactProvenance"),
      sourceSpan: { type: "string" },
    },
  },
  ModelInterpretation: {
    type: "object",
    required: ["semanticChange", "confidence"],
    properties: {
      semanticChange: { type: "string" },
      confidence: { type: "number" },
      policyDimension: {
        type: "string",
        enum: [
          "verifiability",
          "npov",
          "blp",
          "due_weight",
          "protection",
          "edit_warring",
          "notability",
          "copyright",
          "civility",
        ],
      },
      discussionType: {
        type: "string",
        enum: [
          "notability_challenge",
          "sourcing_dispute",
          "neutrality_concern",
          "content_deletion",
          "content_addition",
          "naming_dispute",
          "procedural",
          "other",
        ],
      },
    },
  },
  CertaintyProfile: {
    type: "object",
    required: ["high", "medium", "low", "hedging"],
    properties: {
      high: { type: "number" },
      medium: { type: "number" },
      low: { type: "number" },
      hedging: { type: "number" },
    },
  },
  QuantitativeFinding: {
    type: "object",
    required: ["type", "value", "raw"],
    properties: {
      type: { type: "string" },
      value: { type: "string" },
      raw: { type: "string" },
      sourceSpan: { type: "string" },
    },
  },
  ActorCohortSummary: {
    type: "object",
    properties: {
      actorPseudonym: { type: "string" },
      distinctActors: { type: "integer" },
      singleActor: { type: "boolean" },
      revertedActorPseudonym: { type: "string" },
      actorClass,
      accountAge,
      revertedActorClass: actorClass,
      revertedAccountAge: accountAge,
    },
  },
  EvidenceEvent: {
    type: "object",
    required: [
      "eventType",
      "fromRevisionId",
      "toRevisionId",
      "section",
      "before",
      "after",
      "deterministicFacts",
      "layer",
      "timestamp",
    ],
    properties: {
      schemaVersion: { type: "string" },
      eventId: { type: "string" },
      eventType: { type: "string", enum: [...EVENT_TYPES] },
      claimId: nullable({ type: "string" }),
      fromRevisionId: { type: "integer" },
      toRevisionId: { type: "integer" },
      section: { type: "string" },
      before: { type: "string" },
      after: { type: "string" },
      deterministicFacts: arrayOf(ref("DeterministicFact")),
      modelInterpretation: ref("ModelInterpretation"),
      editMagnitude: { type: "string", enum: ["minor", "moderate", "major"] },
      contentChange: {
        type: "string",
        enum: ["introduction", "removal", "expansion", "compression", "refinement", "rewrite"],
      },
      keyTerms: arrayOf({ type: "string" }),
      certaintyProfile: ref("CertaintyProfile"),
      directionSignal: { type: "string", enum: ["strengthening", "weakening", "neutral"] },
      quantitativeFindings: arrayOf(ref("QuantitativeFinding")),
      actorCohort: ref("ActorCohortSummary"),
      attribution: ref("SourceAttribution"),
      layer: { type: "string", enum: ["observed", "policy_coded", "model_interpretation", "speculative", "unknown"] },
      timestamp: { type: "string" },
    },
  },
  ReplayManifest: {
    type: "object",
    required: [
      "format",
      "generatedAt",
      "pageTitle",
      "analyzerVersions",
      "inputRevisionHashes",
      "outputEventHashes",
      "merkleRoot",
      "manifestHash",
    ],
    properties: {
      format: { const: "refract-replay-manifest/v1" },
      generatedAt: { type: "string" },
      pageTitle: { type: "string" },
      analyzerVersions: { type: "object", additionalProperties: { type: "string" } },
      inputRevisionHashes: arrayOf({ type: "string" }),
      outputEventHashes: arrayOf({ type: "string" }),
      merkleRoot: { type: "string" },
      manifestHash: { type: "string" },
    },
  },
  MerkleProof: {
    type: "object",
    required: ["leafHash", "leafIndex", "siblings", "rootHash"],
    properties: {
      leafHash: { type: "string" },
      leafIndex: { type: "integer" },
      siblings: arrayOf({ type: "string" }),
      rootHash: { type: "string" },
    },
  },
  BundleSignature: {
    type: "object",
    required: ["algorithm", "signs", "keyId", "publicKey", "value"],
    properties: {
      algorithm: { const: "ed25519" },
      signs: { const: "manifestHash" },
      keyId: { type: "string" },
      publicKey: { type: "string" },
      value: { type: "string" },
    },
  },
  ReviewSource: {
    type: "object",
    required: ["kind", "key", "apiUrl", "pageTitle", "pageId"],
    properties: {
      kind: { type: "string", enum: ["mediawiki", "fictional_sample"] },
      key: { type: "string" },
      apiUrl: { type: "string" },
      pageTitle: { type: "string" },
      pageId: { type: "integer" },
    },
  },
  ReviewEntry: {
    allOf: [
      ref("EvidenceEvent"),
      {
        type: "object",
        required: ["source", "entryId", "revisionLinks"],
        properties: {
          source: ref("ReviewSource"),
          entryId: { type: "string" },
          revisionLinks: {
            type: "object",
            required: ["before", "after", "diff"],
            properties: { before: { type: "string" }, after: { type: "string" }, diff: { type: "string" } },
          },
        },
      },
    ],
  },
  HistoryCoverage: {
    type: "object",
    required: ["requested", "observed", "status", "missingRevisionIds", "unavailableRevisionIds", "truncated", "notes"],
    properties: {
      requested: {
        type: "object",
        properties: {
          fromRevisionId: { type: "integer" },
          toRevisionId: { type: "integer" },
          since: { type: "string" },
          limit: { type: "integer" },
        },
      },
      observed: {
        type: "object",
        required: ["fromRevisionId", "toRevisionId", "revisionCount"],
        properties: {
          fromRevisionId: nullable({ type: "integer" }),
          toRevisionId: nullable({ type: "integer" }),
          revisionCount: { type: "integer" },
        },
      },
      status: { type: "string", enum: ["complete", "partial", "insufficient", "unknown"] },
      missingRevisionIds: arrayOf({ type: "integer" }),
      unavailableRevisionIds: arrayOf({ type: "integer" }),
      truncated: { type: "boolean" },
      notes: arrayOf({ type: "string" }),
    },
  },
  ReviewPage: {
    type: "object",
    required: [
      "source",
      "reviewedRevisionId",
      "baselineRevisionId",
      "fetchedRevisionId",
      "latestRevisionId",
      "status",
      "coverage",
      "inputRevisions",
      "entries",
    ],
    properties: {
      source: ref("ReviewSource"),
      reviewedRevisionId: nullable({ type: "integer" }),
      baselineRevisionId: nullable({ type: "integer" }),
      fetchedRevisionId: nullable({ type: "integer" }),
      latestRevisionId: nullable({ type: "integer" }),
      status: {
        type: "string",
        enum: ["baseline_required", "pending", "no_changes", "incomplete", "error"],
      },
      coverage: ref("HistoryCoverage"),
      inputRevisions: arrayOf(ref("Revision")),
      entries: arrayOf(ref("ReviewEntry")),
      attribution: ref("SourceAttribution"),
      error: { type: "string" },
    },
  },
};

const schemas: Record<string, Schema> = {
  "evidence-event": {
    $schema: DRAFT,
    $id: `${SCHEMA_BASE}evidence-event.schema.json`,
    title: "Refract EvidenceEvent",
    description: `One change observed between two revisions (event schema ${EVENT_SCHEMA_VERSION}). Extra properties are allowed so newer producers stay readable by older validators.`,
    ...ref("EvidenceEvent"),
    $defs: defs,
  },
  "replay-manifest": {
    $schema: DRAFT,
    $id: `${SCHEMA_BASE}replay-manifest.schema.json`,
    title: "Refract ReplayManifest",
    description: "Hashes of the input revisions and output events, with their Merkle root and manifest hash.",
    ...ref("ReplayManifest"),
    $defs: defs,
  },
  "verification-bundle": {
    $schema: DRAFT,
    $id: `${SCHEMA_BASE}verification-bundle.schema.json`,
    title: "Refract VerificationBundle",
    description:
      "Events with their replay manifest, Merkle proofs and optional Ed25519 signature. Checked offline by `refract verify`.",
    type: "object",
    required: ["format", "exportedAt", "manifest", "events", "proofs"],
    properties: {
      format: { const: "refract-verification-bundle/v1" },
      exportedAt: { type: "string" },
      manifest: ref("ReplayManifest"),
      events: arrayOf(ref("EvidenceEvent")),
      proofs: arrayOf(ref("MerkleProof")),
      attribution: ref("SourceAttribution"),
      signature: ref("BundleSignature"),
    },
    $defs: defs,
  },
  "evidence-bundle": {
    $schema: DRAFT,
    $id: `${SCHEMA_BASE}evidence-bundle.schema.json`,
    title: "Refract EvidenceBundle",
    description:
      "Input revisions and output events with a SHA-256 bundleHash over the rest of the bundle (`refract export --bundle`).",
    type: "object",
    required: ["format", "generatedAt", "pageTitle", "revisionRange", "inputRevisions", "outputEvents", "bundleHash"],
    properties: {
      format: { const: "refract-evidence-bundle/v1" },
      generatedAt: { type: "string" },
      pageTitle: { type: "string" },
      revisionRange: {
        type: "object",
        required: ["from", "to"],
        properties: { from: { type: "integer" }, to: { type: "integer" } },
      },
      attribution: ref("SourceAttribution"),
      inputRevisions: arrayOf(ref("Revision")),
      outputEvents: arrayOf(ref("EvidenceEvent")),
      bundleHash: { type: "string" },
    },
    $defs: defs,
  },
  "run-receipt": {
    $schema: DRAFT,
    $id: `${SCHEMA_BASE}run-receipt.schema.json`,
    title: "Refract RunReceipt",
    description: "Progress and outcome record written by `--receipt` (format refract-run-receipt/v1).",
    type: "object",
    required: [
      "format",
      "runId",
      "traceId",
      "refractVersion",
      "command",
      "argv",
      "pid",
      "startedAt",
      "updatedAt",
      "endedAt",
      "durationMs",
      "status",
      "exitCode",
      "stopReason",
      "pages",
      "revisionsFetched",
      "api",
      "errors",
    ],
    properties: {
      format: { const: "refract-run-receipt/v1" },
      runId: { type: "string" },
      traceId: { type: "string" },
      refractVersion: { type: "string" },
      command: { type: "string" },
      argv: arrayOf({ type: "string" }),
      pid: { type: "integer" },
      startedAt: { type: "string" },
      updatedAt: { type: "string" },
      endedAt: nullable({ type: "string" }),
      durationMs: { type: "number" },
      status: { type: "string", enum: ["running", "ok", "failed", "interrupted"] },
      exitCode: nullable({ type: "integer" }),
      stopReason: { type: "string", enum: ["running", "completed", "nonzero_exit", "error", "signal"] },
      message: { type: "string" },
      outcome: { type: "string" },
      pages: {
        type: "object",
        required: ["started", "done", "failed"],
        properties: {
          started: { type: "integer" },
          done: { type: "integer" },
          failed: { type: "integer" },
          last: { type: "string" },
        },
      },
      revisionsFetched: { type: "integer" },
      api: {
        type: "object",
        required: ["requests", "retries", "retryWaitMs", "queuedMs", "longQueues", "cacheHits", "cacheMisses"],
        properties: {
          requests: { type: "integer" },
          retries: { type: "integer" },
          retryWaitMs: { type: "number" },
          queuedMs: { type: "number" },
          longQueues: { type: "integer" },
          cacheHits: { type: "integer" },
          cacheMisses: { type: "integer" },
        },
      },
      lastEventAt: { type: "string" },
      errors: arrayOf({
        type: "object",
        required: ["message"],
        properties: { page: { type: "string" }, message: { type: "string" } },
      }),
    },
  },
  "review-report": {
    $schema: DRAFT,
    $id: `${SCHEMA_BASE}review-report.schema.json`,
    title: "Refract ReviewReport",
    description: "Saved review report (format refract-review/v1) with per-page coverage and changed entries.",
    type: "object",
    required: ["format", "analyzerVersion", "depth", "scope", "reportId", "pages"],
    properties: {
      format: { const: "refract-review/v1" },
      analyzerVersion: { type: "string" },
      depth: { const: "detailed" },
      scope: { const: "article_revisions" },
      reportId: { type: "string" },
      pages: arrayOf(ref("ReviewPage")),
    },
    $defs: defs,
  },
};

/** Validate a value against the JSON Schema subset these files use. Returns the failures, with paths. */
function validate(schema: Schema, value: unknown, path = "$", root: Schema = schema): string[] {
  if (typeof schema.$ref === "string") {
    const name = schema.$ref.replace("#/$defs/", "");
    const target = (root.$defs as Record<string, Schema> | undefined)?.[name];
    if (!target) return [`${path}: unresolved $ref ${schema.$ref}`];
    return validate(target, value, path, root);
  }
  const errors: string[] = [];
  if (Array.isArray(schema.anyOf)) {
    const options = schema.anyOf as Schema[];
    if (!options.some((option) => validate(option, value, path, root).length === 0)) {
      errors.push(`${path}: matches none of anyOf`);
    }
    return errors;
  }
  if (Array.isArray(schema.allOf)) {
    for (const part of schema.allOf as Schema[]) errors.push(...validate(part, value, path, root));
  }
  if ("const" in schema && value !== schema.const) errors.push(`${path}: expected ${JSON.stringify(schema.const)}`);
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    errors.push(`${path}: ${JSON.stringify(value)} is not one of ${schema.enum.join(", ")}`);
  }
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  if (types.length) {
    const matches = types.some((type) => {
      if (type === "null") return value === null;
      if (type === "array") return Array.isArray(value);
      if (type === "object") return value !== null && typeof value === "object" && !Array.isArray(value);
      if (type === "integer") return typeof value === "number" && Number.isInteger(value);
      if (type === "number") return typeof value === "number" && Number.isFinite(value);
      return typeof value === type;
    });
    if (!matches) {
      errors.push(
        `${path}: expected ${types.join(" or ")}, got ${value === null ? "null" : Array.isArray(value) ? "array" : typeof value}`,
      );
      return errors;
    }
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const object = value as Record<string, unknown>;
    for (const key of (schema.required as string[] | undefined) ?? []) {
      if (!(key in object)) errors.push(`${path}: missing required property ${key}`);
    }
    const properties = (schema.properties as Record<string, Schema> | undefined) ?? {};
    for (const [key, child] of Object.entries(properties)) {
      if (key in object) errors.push(...validate(child, object[key], `${path}.${key}`, root));
    }
    const additional = schema.additionalProperties;
    if (additional && typeof additional === "object") {
      for (const [key, child] of Object.entries(object)) {
        if (!(key in properties)) errors.push(...validate(additional as Schema, child, `${path}.${key}`, root));
      }
    }
  }
  if (Array.isArray(value) && schema.items && typeof schema.items === "object") {
    for (const [index, item] of value.entries()) {
      errors.push(...validate(schema.items as Schema, item, `${path}[${index}]`, root));
    }
  }
  return errors;
}

function walkJsonl(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkJsonl(full, out);
    else if (entry.name.endsWith(".ndjson") || entry.name.endsWith(".jsonl")) out.push(full);
  }
  return out;
}

function checkExamples(): string[] {
  const failures: string[] = [];
  let events = 0;
  const eventSchema = schemas["evidence-event"];
  if (!eventSchema) return ["Missing evidence-event schema"];
  for (const file of [...walkJsonl(join(ROOT, "docs/examples")), ...walkJsonl(join(ROOT, "demo-data"))]) {
    for (const [index, line] of readFileSync(file, "utf8").split("\n").entries()) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      let value: unknown;
      try {
        value = JSON.parse(trimmed);
      } catch {
        continue; // Non-event fixtures live beside the event captures.
      }
      if (!value || typeof value !== "object" || !("eventType" in value)) continue;
      events++;
      for (const error of validate(eventSchema, value, "$")) {
        failures.push(`${relative(ROOT, file)}:${index + 1} ${error}`);
      }
    }
  }
  if (events === 0) failures.push("No example events were found to validate.");
  return failures;
}

const failures: string[] = [];
if (!check) mkdirSync(OUT_DIR, { recursive: true });
const fileTexts: Record<string, string> = {};
for (const [name, schema] of Object.entries(schemas)) {
  const file = join(OUT_DIR, `${name}.schema.json`);
  const text = `${JSON.stringify(schema, null, 2)}\n`;
  fileTexts[name] = text;
  if (check) {
    let current = "";
    try {
      current = readFileSync(file, "utf8");
    } catch {
      failures.push(`${relative(ROOT, file)} is missing; run bun scripts/json-schema.ts`);
      continue;
    }
    if (current !== text) failures.push(`${relative(ROOT, file)} is stale; run bun scripts/json-schema.ts`);
  } else {
    writeFileSync(file, text);
  }
}

// The CLI's MCP server exposes these as resources, including inside the
// standalone binaries where package files beside the executable may not exist.
const generatedModule = join(ROOT, "packages/evidence-graph/src/schema-files.ts");
const rawModuleText =
  "// Generated by scripts/json-schema.ts; do not edit by hand.\n" +
  "/** The published JSON Schema files, keyed by contract name, for runtime consumers such as MCP resources. */\n" +
  "export const SCHEMA_FILES: Readonly<Record<string, string>> = {\n" +
  Object.entries(fileTexts)
    .map(([name, text]) => `  ${JSON.stringify(name)}: ${JSON.stringify(text)},`)
    .join("\n") +
  "\n};\n";
// Format through the repository's Biome so the generated file matches what
// `biome ci` expects; fall back to the raw text if Biome is unavailable.
const biomeBin = join(ROOT, "node_modules/.bin", process.platform === "win32" ? "biome.cmd" : "biome");
const biome = spawnSync(biomeBin, ["format", "--stdin-file-path", generatedModule], {
  input: rawModuleText,
  encoding: "utf8",
  shell: process.platform === "win32",
});
const moduleText = biome.status === 0 && biome.stdout ? biome.stdout : rawModuleText;
if (check) {
  let current = "";
  try {
    current = readFileSync(generatedModule, "utf8");
  } catch {
    failures.push(`${relative(ROOT, generatedModule)} is missing; run bun scripts/json-schema.ts`);
  }
  if (current && current !== moduleText) {
    failures.push(`${relative(ROOT, generatedModule)} is stale; run bun scripts/json-schema.ts`);
  }
} else {
  writeFileSync(generatedModule, moduleText);
}

if (check) {
  failures.push(...checkExamples());
  if (failures.length) {
    console.error(failures.slice(0, 40).join("\n"));
    if (failures.length > 40) console.error(`... and ${failures.length - 40} more`);
    process.exit(1);
  }
  console.log("JSON Schema files are current and every captured event validates.");
} else {
  console.log(`Wrote ${Object.keys(schemas).length} JSON Schema files to packages/evidence-graph/schemas/.`);
}
