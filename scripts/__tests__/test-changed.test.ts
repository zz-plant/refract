import { describe, expect, it } from "vitest";
import { indirectTests } from "../test-changed.js";

const tests = new Map([
  ["tests/markdown-links.test.ts", "reads every page"],
  ["packages/cli/src/__tests__/review-cli.test.ts", 'resolve("packages/cli/dist/src/cli.js")'],
  ["packages/analyzers/src/__tests__/wording.test.ts", 'import { wording } from "../wording.js";'],
  ["scripts/__tests__/release-tag.test.ts", 'run("scripts/release-tag.ts")'],
]);

describe("indirectTests", () => {
  it("always includes the tests of the repository's own files", () => {
    expect(indirectTests(tests, ["docs/recipes.md"])).toEqual(["tests/markdown-links.test.ts"]);
  });

  it("includes tests of the compiled packages when a package changed", () => {
    expect(indirectTests(tests, ["packages/analyzers/src/lifespans.ts"])).toEqual([
      "tests/markdown-links.test.ts",
      "packages/cli/src/__tests__/review-cli.test.ts",
    ]);
  });

  it("includes a test that names a changed file", () => {
    expect(indirectTests(tests, ["scripts/release-tag.ts"])).toContain("scripts/__tests__/release-tag.test.ts");
  });
});
