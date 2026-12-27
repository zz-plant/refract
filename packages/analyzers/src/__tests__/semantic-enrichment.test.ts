import type { EvidenceEvent } from "@refract-org/evidence-graph";
import { describe, expect, it } from "vitest";
import {
  buildSemanticEnrichmentProvenance,
  computeSourceSnapshotHash,
  enrichEvidenceEvent,
  extractQuantitativeFindings,
} from "../semantic-enrichment.js";

function makeEvent(overrides?: Partial<EvidenceEvent>): EvidenceEvent {
  return {
    eventType: "sentence_first_seen",
    fromRevisionId: 1,
    toRevisionId: 2,
    section: "body",
    before: "",
    after: "The study demonstrated significant results.",
    deterministicFacts: [],
    layer: "observed",
    timestamp: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("computeCertaintyProfile", () => {
  it("counts each distinct pattern once per category in one combined pass", async () => {
    const { computeCertaintyProfile } = await import("../semantic-enrichment.js");
    expect(
      computeCertaintyProfile(
        "The study demonstrated robust effects; it may possibly show evidence, however limited. Demonstrated again.",
      ),
    ).toEqual({ high: 2, medium: 1, low: 3, hedging: 1 });
  });

  it("still finds patterns inside longer words", async () => {
    const { computeCertaintyProfile } = await import("../semantic-enrichment.js");
    // "limited" inside "unlimited", "while" inside "meanwhile".
    expect(computeCertaintyProfile("An unlimited budget; meanwhile, the plan proceeded.")).toEqual({
      high: 0,
      medium: 0,
      low: 1,
      hedging: 1,
    });
  });
});

describe("buildSemanticEnrichmentProvenance", () => {
  it("produces identical Merkle roots for identical parameters and snapshots", () => {
    const params = {
      sourceSnapshotHash: computeSourceSnapshotHash(makeEvent()),
      parameterFootprint: { depth: "brief", profileHedges: true },
      effectiveAt: "2026-01-01T00:00:00Z",
    };

    const a = buildSemanticEnrichmentProvenance(params);
    const b = buildSemanticEnrichmentProvenance(params);

    expect(a.merkleRoot).toBe(b.merkleRoot);
    expect(a.merkleRoot).toMatch(/^[0-9a-f]{64}$/);
  });

  it("produces different Merkle roots when the parameter footprint changes", () => {
    const baseParams = {
      sourceSnapshotHash: computeSourceSnapshotHash(makeEvent({ after: "Data showed a reduction." })),
      parameterFootprint: { depth: "brief", profileHedges: true },
      effectiveAt: "2026-01-01T00:00:00Z",
    };

    const unchanged = buildSemanticEnrichmentProvenance(baseParams);
    const changed = buildSemanticEnrichmentProvenance({
      ...baseParams,
      parameterFootprint: { ...baseParams.parameterFootprint, depth: "full" },
    });

    expect(unchanged.merkleRoot).not.toBe(changed.merkleRoot);
  });

  it("produces different Merkle roots when the source snapshot changes", () => {
    const eventA = makeEvent({ after: "The trial was conclusive." });
    const eventB = makeEvent({ after: "The trial was inconclusive." });

    const params = {
      parameterFootprint: { depth: "brief" },
      effectiveAt: "2026-01-01T00:00:00Z",
    };

    const a = buildSemanticEnrichmentProvenance({
      sourceSnapshotHash: computeSourceSnapshotHash(eventA),
      ...params,
    });
    const b = buildSemanticEnrichmentProvenance({
      sourceSnapshotHash: computeSourceSnapshotHash(eventB),
      ...params,
    });

    expect(a.merkleRoot).not.toBe(b.merkleRoot);
  });

  it("returns all required FactProvenance fields", () => {
    const provenance = buildSemanticEnrichmentProvenance({
      sourceSnapshotHash: computeSourceSnapshotHash(makeEvent()),
      parameterFootprint: { depth: "brief" },
      effectiveAt: "2026-01-01T00:00:00Z",
    });

    expect(provenance.merkleRoot).toMatch(/^[0-9a-f]{64}$/);
    expect(provenance.sourceSnapshotHash).toMatch(/^[0-9a-f]{64}$/);
    expect(provenance.parameterFootprint).toEqual({ depth: "brief" });
    expect(provenance.effectiveAt).toBe("2026-01-01T00:00:00Z");
    expect(provenance.analyzer).toBe("@refract-org/analyzers/semantic-enrichment");
    expect(provenance.inputHashes).toEqual([provenance.sourceSnapshotHash]);
  });
});

describe("enrichEvidenceEvent", () => {
  it("computes the six enrichment fields", () => {
    const event = makeEvent({ after: "The study demonstrated robust effects (p < 0.05)." });
    const result = enrichEvidenceEvent(event);

    expect(result.editMagnitude).toBe("minor");
    expect(result.contentChange).toBe("introduction");
    expect(result.keyTerms).toContain("robust");
    expect(result.certaintyProfile.high).toBeGreaterThan(0);
    expect(result.quantitativeFindings.length).toBeGreaterThan(0);
  });

  it("attaches a FactProvenance block keyed to source snapshot and parameters", () => {
    const event = makeEvent({ after: "The study demonstrated robust effects." });
    const parameters = { depth: "brief" };
    const result = enrichEvidenceEvent(event, { parameters });

    expect(result.provenance.merkleRoot).toMatch(/^[0-9a-f]{64}$/);
    expect(result.provenance.sourceSnapshotHash).toBe(computeSourceSnapshotHash(event));
    expect(result.provenance.parameterFootprint).toEqual(parameters);
    expect(result.provenance.effectiveAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("computes certainty profiles and extracts key terms on Arabic revision text", () => {
    const event = makeEvent({
      before: "يزعم التقرير أنه ربما هناك معلومات غير واضح مصدرها.",
      after: "أكدت الدراسات الأكاديمية وأجمع الباحثون على ما يثبت هذه النتائج، ومع ذلك بقيت بعض التفاصيل قيد النقاش.",
    });
    const result = enrichEvidenceEvent(event);

    expect(result.certaintyProfile.high).toBeGreaterThanOrEqual(2);
    expect(result.certaintyProfile.hedging).toBeGreaterThanOrEqual(1);
    expect(result.directionSignal).toBe("strengthening");
    expect(result.keyTerms).toContain("الدراسات");
    expect(result.keyTerms).toContain("الأكاديمية");
  });
});

describe("extractQuantitativeFindings", () => {
  const found = (text: string) => extractQuantitativeFindings(text).map((f) => `${f.type} ${f.value}`);

  it("reads whole numbers in intervals and percentages", () => {
    expect(found("95% CI 0.61–0.89, up 12.5%")).toEqual([
      "confidenceInterval 0.61–0.89",
      "percentage 95%",
      "percentage 12.5%",
    ]);
    // With three parts, the percentage is what the last two make.
    expect(found("1.22.3%")).toEqual(["percentage 22.3%"]);
  });

  it("reads a very long number in linear time", () => {
    const start = performance.now();
    expect(found("7".repeat(100_000))).toEqual([]);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});
