import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { addRelease, mergeEntries, parseEntry, waitingFiles } from "../changelog.js";

const fixed = parseEntry("a.md", "### Fixed\n- **One** (#1).\n");
const both = parseEntry("b.md", "Read this first.\n\n### Added\n- **Two** (#2).\n\n### Fixed\n- **Three** (#2).\n");

describe("the files waiting in changelog/", () => {
  it("contains only files that can go into a release", () => {
    for (const path of waitingFiles(".")) {
      expect(() => parseEntry(path, readFileSync(path, "utf8")), path).not.toThrow();
    }
  });
});

describe("parseEntry", () => {
  it.each([
    ["- **No heading.**", /needs a heading/],
    ["### Improved\n- **Unknown heading.**", /is not one of/],
    ["### Fixed\nNo list item.", /needs a list item/],
    ["## 0.15.0\n\n### Fixed\n- **A version heading.**", /only ### headings/],
  ])("refuses %j", (text, message) => {
    expect(() => parseEntry("bad.md", text)).toThrow(message);
  });
});

describe("mergeEntries", () => {
  it("puts every file's items under one heading each, below the introductions", () => {
    expect(mergeEntries([fixed, both])).toBe(
      "Read this first.\n\n### Added\n- **Two** (#2).\n\n### Fixed\n- **One** (#1).\n- **Three** (#2).",
    );
  });
});

describe("addRelease", () => {
  const older = "## 0.1.0 (2026-01-01)\n\n### Fixed\n- **Old** (#0).\n";

  it("adds the version above the last one and leaves the rest alone", () => {
    expect(addRelease(`# Changelog\n\n${older}`, "0.2.0", "2026-02-02", [fixed])).toBe(
      `# Changelog\n\n## 0.2.0 (2026-02-02)\n\n### Fixed\n- **One** (#1).\n\n${older}`,
    );
  });

  it("takes in a hand-written Unreleased section", () => {
    const changelog = `# Changelog\n\n## Unreleased\n\n### Fixed\n- **By hand.**\n\n${older}`;
    expect(addRelease(changelog, "0.2.0", "2026-02-02", [fixed])).toBe(
      `# Changelog\n\n## 0.2.0 (2026-02-02)\n\n### Fixed\n- **By hand.**\n- **One** (#1).\n\n${older}`,
    );
  });
});
