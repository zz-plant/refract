import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { EVENT_SCHEMA_VERSION, EVENT_TYPES } from "../index.js";

const schemaDir = fileURLToPath(new URL("../../schemas/", import.meta.url));

interface JsonSchema {
  description?: string;
  properties: Record<string, { const?: string; enum?: string[] }>;
  $defs: Record<string, { properties: Record<string, { const?: string; enum?: string[] }> }>;
}

const read = (name: string) => JSON.parse(readFileSync(`${schemaDir}${name}`, "utf8")) as JsonSchema;

describe("published JSON Schema files", () => {
  it("list the same event types as EVENT_TYPES", () => {
    const schema = read("evidence-event.schema.json");
    const eventType = schema.$defs.EvidenceEvent.properties.eventType;
    expect(eventType.enum).toEqual([...EVENT_TYPES]);
  });

  it("use the current event schema version in the description", () => {
    const schema = read("evidence-event.schema.json");
    expect(schema.description).toContain(EVENT_SCHEMA_VERSION);
  });

  it("pin the format discriminator of each bundle and record", () => {
    expect(read("evidence-bundle.schema.json").properties.format.const).toBe("refract-evidence-bundle/v1");
    expect(read("verification-bundle.schema.json").properties.format.const).toBe("refract-verification-bundle/v1");
    expect(read("replay-manifest.schema.json").$defs.ReplayManifest.properties.format.const).toBe(
      "refract-replay-manifest/v1",
    );
    expect(read("run-receipt.schema.json").properties.format.const).toBe("refract-run-receipt/v1");
    expect(read("review-report.schema.json").properties.format.const).toBe("refract-review/v1");
  });
});
