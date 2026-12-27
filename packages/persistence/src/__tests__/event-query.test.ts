import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("Persistence indexed event store & query engine (node:sqlite)", () => {
  it("indexes events, facts, and FTS5 text, and supports corpus-wide queries and aggregations", () => {
    const dir = mkdtempSync(join(tmpdir(), "refract-query-"));
    try {
      const script = `
        import { Persistence } from "./packages/persistence/dist/src/index.js";
        const db = new Persistence({ dbPath: process.argv[1] });
        const plutoEvents = [
          {
            eventType: "citation_removed",
            fromRevisionId: 10,
            toRevisionId: 11,
            section: "Orbit",
            before: "<ref>https://nasa.gov/pluto</ref>",
            after: "",
            deterministicFacts: [
              { fact: "citation_source", detail: "domain=nasa.gov url=https://nasa.gov/pluto" },
              { fact: "citation_anchor_status", detail: "anchors=1 kept=1 unsourced=1" },
            ],
            layer: "observed",
            timestamp: "2025-01-10T00:00:00Z",
          },
          {
            eventType: "citation_removed",
            fromRevisionId: 11,
            toRevisionId: 12,
            section: "Orbit",
            before: "<ref>https://example.org/old</ref>",
            after: "",
            deterministicFacts: [
              { fact: "citation_source", detail: "domain=example.org url=https://example.org/old" },
              { fact: "citation_anchor_status", detail: "anchors=1 kept=0 unsourced=0" },
            ],
            layer: "observed",
            timestamp: "2025-02-15T00:00:00Z",
          },
          {
            eventType: "sentence_modified",
            fromRevisionId: 12,
            toRevisionId: 13,
            section: "Discovery",
            before: "Pluto was discovered by Clyde Tombaugh in 1930.",
            after: "Pluto was discovered by Clyde Tombaugh at Lowell Observatory in 1930.",
            deterministicFacts: [{ fact: "sentence_modified", detail: "sentence_length=69" }],
            layer: "observed",
            directionSignal: "strengthening",
            timestamp: "2025-02-20T00:00:00Z",
          },
        ];
        const marsEvents = [
          {
            eventType: "citation_added",
            fromRevisionId: 20,
            toRevisionId: 21,
            section: "Atmosphere",
            before: "",
            after: "<ref>https://nasa.gov/mars</ref>",
            deterministicFacts: [
              { fact: "citation_source", detail: "domain=nasa.gov url=https://nasa.gov/mars" },
            ],
            layer: "observed",
            timestamp: "2025-01-12T00:00:00Z",
          },
        ];

        // Insert twice to verify idempotency
        db.insertEvents("Pluto", plutoEvents);
        db.insertEvents("Pluto", plutoEvents);
        db.insertEvents("Mars", marsEvents);

        const total = db.countEvents();
        const unsourced = db.queryEvents({ unsourcedOnly: true });
        const byDomainNasa = db.queryEvents({ domain: "nasa.gov" });
        const ftsLowell = db.queryEvents({ textSearch: "Lowell Observatory" });
        const febOnly = db.queryEvents({ since: "2025-02-01T00:00:00Z", until: "2025-02-28T23:59:59Z" });
        const byPage = db.aggregateEvents("page");
        const byDomain = db.aggregateEvents("domain");
        const byMonth = db.aggregateEvents("month");
        db.close();

        console.log(JSON.stringify({ total, unsourced, byDomainNasa, ftsLowell, febOnly, byPage, byDomain, byMonth }));
      `;
      const res = JSON.parse(execFileSync("bun", ["--eval", script, join(dir, "corpus.db")], { encoding: "utf8" }));

      expect(res.total).toBe(4);
      expect(res.unsourced).toHaveLength(1);
      expect(res.unsourced[0].pageTitle).toBe("Pluto");
      expect(res.unsourced[0].toRevisionId).toBe(11);

      expect(res.byDomainNasa).toHaveLength(2);
      expect(res.byDomainNasa.map((e: { pageTitle: string }) => e.pageTitle)).toEqual(["Pluto", "Mars"]);

      expect(res.ftsLowell).toHaveLength(1);
      expect(res.ftsLowell[0].section).toBe("Discovery");

      expect(res.febOnly).toHaveLength(2);
      expect(res.byPage).toEqual([
        { key: "Pluto", count: 3 },
        { key: "Mars", count: 1 },
      ]);
      expect(res.byDomain).toEqual([
        { key: "nasa.gov", count: 2 },
        { key: "example.org", count: 1 },
      ]);
      expect(res.byMonth).toEqual([
        { key: "2025-01", count: 2 },
        { key: "2025-02", count: 2 },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
