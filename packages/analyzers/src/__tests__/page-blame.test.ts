import { blamePage } from "@refract-org/analyzers";
import type { Revision } from "@refract-org/evidence-graph";
import { describe, expect, it } from "vitest";

function rev(revId: number, day: number, content: string, user?: string): Revision {
  return {
    revId,
    parentId: revId > 1 ? revId - 1 : undefined,
    pageId: 1,
    pageTitle: "Pluto",
    timestamp: new Date(Date.UTC(2025, 0, day)).toISOString(),
    user,
    comment: `Edit ${revId}`,
    content,
    size: content.length,
    minor: false,
  };
}

describe("blamePage", () => {
  it("attributes origin revisions across untouched, modified, and blank-and-restored sentences", () => {
    const s1 = "Pluto is a dwarf planet in the Kuiper belt, a ring of bodies beyond the orbit of Neptune.";
    const s2 = "It was discovered by Clyde Tombaugh in 1930 at Lowell Observatory in Flagstaff.";
    const s2Edited = "It was discovered by Clyde Tombaugh in 1930 at Lowell Observatory in Arizona.";
    const s3 = "In 2006, the International Astronomical Union formally defined the term planet.";

    const history = [
      rev(1, 1, `${s1}\n\n== History ==\n${s2}`, "Alice"),
      rev(2, 2, `${s1}\n\n== History ==\n${s2Edited}`, "Bob"),
      rev(3, 3, "vandalism", "Vandal"),
      rev(4, 4, `${s1}\n\n== History ==\n${s2Edited}`, "Carol"),
      rev(5, 5, `${s1}\n\n== History ==\n${s2Edited}\n\n${s3}`, "Dave"),
    ];

    const result = blamePage(history);
    expect(result.targetRevId).toBe(5);
    expect(result.analyzedRevisions).toBe(5);
    expect(result.sentences).toHaveLength(3);

    const [b1, b2, b3] = result.sentences;
    // Untouched sentence survives blank-and-restore with original introducer preserved
    expect(b1.introducedRevId).toBe(1);
    expect(b1.introducedActorPseudonym).toBe("Actor_1");
    expect(b1.section).toBe("(lead)");
    expect(b1.editCount).toBe(0);
    expect(b1.removalCount).toBe(1);
    expect(b1.reintroductionCount).toBe(1);
    expect(b1.survivalRevisions).toBe(4);
    expect(b1.survivalMs).toBe(4 * 86_400_000);

    // Modified sentence keeps origin rev 1, tracks edit rev 2 and originalText
    expect(b2.introducedRevId).toBe(1);
    expect(b2.lastModifiedRevId).toBe(2);
    expect(b2.originalText).toBe(s2);
    expect(b2.editCount).toBe(1);
    expect(b2.removalCount).toBe(1);
    expect(b2.reintroductionCount).toBe(1);
    expect(b2.section).toBe("History");

    // Newly added sentence in rev 5
    expect(b3.introducedRevId).toBe(5);
    expect(b3.introducedActorPseudonym).toBe("Actor_5");
    expect(b3.survivalRevisions).toBe(1);
    expect(b3.survivalMs).toBe(0);
  });

  it("supports blaming an earlier targetRevId", () => {
    const s1 = "Mars is the fourth planet from the Sun in the Solar System.";
    const s2 = "Mars has two small and irregularly shaped moons named Phobos and Deimos.";
    const history = [rev(10, 1, s1, "Alice"), rev(11, 2, `${s1} ${s2}`, "Bob")];

    const at10 = blamePage(history, { targetRevId: 10 });
    expect(at10.targetRevId).toBe(10);
    expect(at10.sentences).toHaveLength(1);
    expect(at10.sentences[0].introducedRevId).toBe(10);
  });
});
