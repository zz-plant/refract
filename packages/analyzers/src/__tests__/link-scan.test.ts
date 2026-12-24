import { describe, expect, it } from "vitest";
import { extractCategories } from "../category-tracker.js";
import { extractWikilinks } from "../wikilink-extractor.js";

/** The regular expressions these two used before, as the reference for what counts as a link. */
const matches = (text: string, pattern: RegExp) => [
  ...new Set(
    [...text.matchAll(pattern)].map((match) => match[1].trim().toLowerCase().replaceAll("_", " ")).filter(Boolean),
  ),
];

describe("reading links", () => {
  it("finds the same categories and links as a regular expression, on 20,000 made-up texts", () => {
    const pieces = ["[[", "[", "]]", "]", "|", "Category:", "[[category:", "a", "B_c", " ", "\n", "\\"];
    let seed = 1;
    const next = (limit: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % limit;
    };
    for (let i = 0; i < 20_000; i++) {
      const text = Array.from({ length: 1 + next(14) }, () => pieces[next(pieces.length)]).join("");
      expect({ text, found: extractCategories(text) }).toEqual({
        text,
        found: matches(text, /\[\[Category:([^\]|]+)(?:\|[^\]]*)?\]\]/gi),
      });
      const links = matches(text, /\[\[([^\]]+?)(?:\|([^\]]*))?\]\]/g).filter((link) => !link.startsWith("category:"));
      expect({ text, found: extractWikilinks(text).filter(Boolean) }).toEqual({ text, found: links });
    }
  });

  it("reads 2 MB of unclosed links in one pass", () => {
    const started = performance.now();
    extractCategories("[[category:\\|".repeat(150_000));
    extractWikilinks("[[\\".repeat(700_000));
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
