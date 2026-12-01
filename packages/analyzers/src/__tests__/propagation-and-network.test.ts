import { describe, expect, it } from "vitest";
import { analyzeCitationNetwork } from "../citation-tracker.js";
import { detectTextPropagation } from "../propagation-detector.js";

describe("detectTextPropagation", () => {
  it("detects identical texts as significant borrowing with similarity 1.0", () => {
    const text =
      "This is a specific test paragraph detailing procedural safeguards and standardized definitions for general usage.";
    const result = detectTextPropagation(text, text);

    expect(result.jaccardSimilarity).toBe(1.0);
    expect(result.isSignificantBorrowing).toBe(true);
    expect(result.borrowedSpans.length).toBeGreaterThan(0);
  });

  it("detects borrowed verbatim passage embedded inside a different document", () => {
    const sourceBoilerplate =
      "All authorized entities must submit quarterly compliance disclosures detailing all operational expenditures and administrative allocations.";
    const targetDocument = `
      Section 4. Overview of Administrative Procedures.
      The committee reviewed the initial findings on Monday.
      All authorized entities must submit quarterly compliance disclosures detailing all operational expenditures and administrative allocations.
      Further revisions will be reviewed at the subsequent meeting.
    `;

    const result = detectTextPropagation(sourceBoilerplate, targetDocument, { minSpanTokens: 6 });

    expect(result.borrowedSpans.length).toBeGreaterThanOrEqual(1);
    expect(result.sharedTokenCount).toBeGreaterThan(10);
    expect(result.isSignificantBorrowing).toBe(true);
    expect(result.borrowedSpans[0].text).toContain("quarterly compliance disclosures");
  });

  it("reports zero similarity and no borrowed spans for unrelated texts", () => {
    const textA = "The rapid development of photovoltaic solar energy across the continent.";
    const textB = "Ancient Roman architecture incorporated arches and concrete domes extensively.";

    const result = detectTextPropagation(textA, textB);
    expect(result.jaccardSimilarity).toBe(0);
    expect(result.borrowedSpans).toHaveLength(0);
    expect(result.isSignificantBorrowing).toBe(false);
  });
});

describe("analyzeCitationNetwork", () => {
  it("computes concentration metrics and top domains", () => {
    const citations = [
      { url: "https://example.org/study1", raw: "<ref>example.org</ref>" },
      { url: "https://example.org/study2", raw: "<ref>example.org</ref>" },
      { url: "https://example.org/study3", raw: "<ref>example.org</ref>" },
      { url: "https://independent-journal.org/paper", raw: "<ref>independent</ref>" },
    ];

    const analysis = analyzeCitationNetwork(citations);
    expect(analysis.uniqueSourceCount).toBe(4);
    expect(analysis.domainDistribution["example.org"]).toBe(3);
    expect(analysis.domainDistribution["independent-journal.org"]).toBe(1);
    expect(analysis.sourceConcentrationIndex).toBeGreaterThan(0.5);
    expect(analysis.isHighConcentration).toBe(true);
  });

  it("handles empty citations gracefully", () => {
    const analysis = analyzeCitationNetwork([]);
    expect(analysis.uniqueSourceCount).toBe(0);
    expect(analysis.sourceConcentrationIndex).toBe(0);
    expect(analysis.isHighConcentration).toBe(false);
  });
});

describe("detectTextPropagation span search", () => {
  // The span search as it was before the target's token runs were indexed: every target
  // position tried for every source token. Kept here as the reference the indexed search must match.
  function spansByFullScan(sourceText: string, targetText: string, minSpanTokens: number) {
    const tokenize = (text: string) => {
      const tokens: string[] = [];
      const offsets: number[] = [];
      for (const m of text.matchAll(/[^\s\p{P}]+|\p{P}+/gu)) {
        tokens.push(m[0].toLowerCase());
        offsets.push(m.index);
      }
      return { tokens, offsets };
    };
    const src = tokenize(sourceText);
    const tgt = tokenize(targetText);
    const spans: { text: string; tokenCount: number; sourceIndex: number; targetIndex: number }[] = [];
    let sIdx = 0;
    while (sIdx < src.tokens.length) {
      let best = 0;
      let bestT = -1;
      for (let tIdx = 0; tIdx < tgt.tokens.length; tIdx++) {
        let len = 0;
        while (
          sIdx + len < src.tokens.length &&
          tIdx + len < tgt.tokens.length &&
          src.tokens[sIdx + len] === tgt.tokens[tIdx + len]
        )
          len++;
        if (len > best) {
          best = len;
          bestT = tIdx;
        }
      }
      if (best >= minSpanTokens && bestT !== -1) {
        const end = sIdx + best - 1;
        spans.push({
          text: sourceText.slice(src.offsets[sIdx], src.offsets[end] + src.tokens[end].length),
          tokenCount: best,
          sourceIndex: src.offsets[sIdx],
          targetIndex: tgt.offsets[bestT],
        });
        sIdx += best;
      } else sIdx++;
    }
    return spans;
  }

  // A small vocabulary, so runs repeat and one source run starts at several target positions.
  function words(seed: number, count: number, vocabulary: number): string {
    let state = seed;
    const next = () => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state;
    };
    return Array.from({ length: count }, () => (next() % 11 === 0 ? "." : `w${next() % vocabulary}`)).join(" ");
  }

  it.each([0, 1, 2, 5, 8, 30])("finds the spans a full scan finds, with minSpanTokens %i", (minSpanTokens) => {
    for (let seed = 1; seed <= 12; seed++) {
      const shared = words(seed * 7, 60, 4);
      const source = `${words(seed, 120, 3 + (seed % 5))} ${shared} ${words(seed + 100, 80, 6)}`;
      const target = `${words(seed + 200, 90, 3 + (seed % 4))} ${shared} ${words(seed + 300, 40, 5)} ${shared}`;
      expect(detectTextPropagation(source, target, { minSpanTokens }).borrowedSpans).toEqual(
        spansByFullScan(source, target, minSpanTokens),
      );
    }
  });

  it("takes the first of equally long matches, and a source shorter than a span finds none", () => {
    const run = "alpha beta gamma delta epsilon zeta eta theta";
    const result = detectTextPropagation(run, `${run} and then ${run}`);
    expect(result.borrowedSpans).toEqual([{ text: run, tokenCount: 8, sourceIndex: 0, targetIndex: 0 }]);
    expect(detectTextPropagation("alpha beta gamma", `${run} and then ${run}`).borrowedSpans).toEqual([]);
  });
});
