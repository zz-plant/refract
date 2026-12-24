import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../commands/analyze.js", () => ({
  runAnalyze: vi.fn(async () => ({ events: [], revisions: [] })),
}));

import { createHash } from "node:crypto";
import {
  createEventIdentity,
  type EvidenceEvent,
  type Revision,
  verifyVerificationBundle,
} from "@refract-org/evidence-graph";
import { sourceAttribution } from "@refract-org/ingestion";
import { runAnalyze } from "../commands/analyze.js";
import { runExport } from "../commands/export.js";

function revision(revId: number, timestamp: string): Revision {
  return { revId, pageId: 42, pageTitle: "Earth", timestamp, comment: "", content: "", size: 0, minor: false };
}

function event(overrides: Partial<EvidenceEvent>): EvidenceEvent {
  return {
    eventType: "citation_removed",
    fromRevisionId: 10,
    toRevisionId: 20,
    section: "body",
    before: "",
    after: "",
    deterministicFacts: [{ fact: "citation_changed", detail: "type=removed" }],
    layer: "observed",
    timestamp: "2020-01-02T00:00:00Z",
    ...overrides,
  };
}

describe("export with nothing to export", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("writes nothing to stdout, so an empty NDJSON file stays empty", async () => {
    const stdout = vi.spyOn(console, "log").mockImplementation(() => {});
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});

    await runExport("Earth", "ndjson");

    expect(stdout).not.toHaveBeenCalled();
    expect(stderr).toHaveBeenCalledWith("No events to export.");
  });
});

describe("export formats", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("json reports the analyzed revisions, not the events, as its range and counts", async () => {
    // Three events land on the one transition 10 → 20. The report said five
    // revisions from 369393212 to 369393212 for a two-revision Bitcoin range.
    vi.mocked(runAnalyze).mockResolvedValueOnce({
      events: [event({}), event({ section: "History" }), event({ eventType: "citation_added" })],
      revisions: [revision(10, "2020-01-01T00:00:00Z"), revision(20, "2020-01-02T00:00:00Z")],
    } as Awaited<ReturnType<typeof runAnalyze>>);
    const stdout = vi.spyOn(console, "log").mockImplementation(() => {});

    await runExport("Earth", "json");

    const report = JSON.parse(stdout.mock.calls[0]?.[0] as string);
    expect(report.pageId).toBe(42);
    expect(report.analyzedRevisionRange).toEqual({ from: 10, to: 20 });
    expect(report.timeline.totalRevisions).toBe(2);
    expect(report.timeline.analyzedRevisions).toBe(2);
    expect(report.timeline.dateRange).toEqual({ start: "2020-01-01T00:00:00Z", end: "2020-01-02T00:00:00Z" });
    expect(report.timeline.events).toHaveLength(3);
  });

  it("flattened csv quotes the JSON columns, so a row keeps its column count", async () => {
    const withProvenance = event({
      deterministicFacts: [
        {
          fact: "citation_changed",
          provenance: {
            analyzer: "citation-tracker",
            version: "1",
            inputHashes: ["a", "b"],
            parameters: { x: 1, y: 2 },
          },
        },
      ],
    });
    vi.mocked(runAnalyze).mockResolvedValueOnce({
      events: [withProvenance],
      revisions: [revision(10, "2020-01-01T00:00:00Z"), revision(20, "2020-01-02T00:00:00Z")],
    } as Awaited<ReturnType<typeof runAnalyze>>);
    const stdout = vi.spyOn(console, "log").mockImplementation(() => {});

    await runExport("Earth", "csv", undefined, false, undefined, false, undefined, true);

    const [header, row] = String(stdout.mock.calls[0]?.[0]).split("\n");
    expect(row).toContain('"[""a"",""b""]"');
    expect(row).toContain('"{""x"":1,""y"":2}"');
    expect(header?.split(",")).toHaveLength(18);
  });

  describe("credit", () => {
    const attribution = sourceAttribution("Earth");
    const analyzed = () =>
      vi.mocked(runAnalyze).mockResolvedValueOnce({
        events: [event({}), event({ section: "History" })],
        revisions: [revision(10, "2020-01-01T00:00:00Z"), revision(20, "2020-01-02T00:00:00Z")],
        attribution,
      } as Awaited<ReturnType<typeof runAnalyze>>);
    const output = async (format: string, ...rest: unknown[]) => {
      analyzed();
      const stdout = vi.spyOn(console, "log").mockImplementation(() => {});
      await (runExport as (...args: unknown[]) => Promise<void>)("Earth", format, undefined, ...rest);
      const lines = stdout.mock.calls.map(([line]) => String(line));
      stdout.mockRestore();
      return lines;
    };

    it("is on every NDJSON line, and leaves each event's ID as it was", async () => {
      const lines = (await output("ndjson")).map((line) => JSON.parse(line));
      expect(lines).toHaveLength(2);
      for (const line of lines) {
        expect(line.attribution).toEqual(attribution);
        const { attribution: _credit, eventId, ...plain } = line;
        expect(eventId).toBe(createEventIdentity(plain));
      }
    });

    it("is once on a JSON report and in the last columns of both CSVs", async () => {
      expect(JSON.parse((await output("json"))[0]).attribution).toEqual(attribution);

      const credit = `Earth,${attribution.url},CC BY-SA 4.0,${attribution.licenseUrl}`;
      const [plain] = await output("csv");
      expect(plain.split("\n")[0]).toMatch(/^timestamp,eventType,.*,facts,pageTitle,sourceUrl,license,licenseUrl$/);
      expect(plain.split("\n")[1].endsWith(credit)).toBe(true);
      const [flat] = await output("csv", false, undefined, false, undefined, true);
      expect(flat.split("\n")[0]).toMatch(/parameters_json,page_title,source_url,license,license_url$/);
      expect(flat.split("\n")[1].endsWith(credit)).toBe(true);
    });

    it("is inside an evidence bundle's hash, and beside a verification bundle that still verifies", async () => {
      const { bundleHash, ...bundle } = JSON.parse((await output("json", true))[0]);
      expect(bundle.attribution).toEqual(attribution);
      expect(createHash("sha256").update(JSON.stringify(bundle)).digest("hex")).toBe(bundleHash);

      const proof = JSON.parse((await output("json", false, undefined, false, undefined, false, true))[0]);
      expect(proof.attribution).toEqual(attribution);
      expect(verifyVerificationBundle(proof)).toMatchObject({ valid: true });
    });

    it("links the page, its contributors and its license under the HTML report", async () => {
      analyzed();
      const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
      await runExport("Earth", "html");
      const html = String(write.mock.calls[0]?.[0]);
      write.mockRestore();
      const footer = html.slice(html.indexOf("<footer"), html.indexOf("</footer>"));
      expect(footer).toContain('href="https://en.wikipedia.org/w/index.php?title=Earth"');
      expect(footer).toContain("action=history");
      expect(footer).toContain("CC BY-SA 4.0</a>");
    });
  });
});
