/**
 * Release helper — bumps version, writes the changelog section from the files in changelog/,
 * and commits. Run: bun scripts/release.ts <major|minor|patch>
 *
 * Reads the current version from the root package.json, bumps it according to the
 * specified level, moves the files in changelog/ into CHANGELOG.md, and commits.
 *
 * The CLI ships as the project version, so the bump is written to every place that
 * carries it: the root package.json, packages/cli/package.json, the constant the CLI
 * stamps into its output (packages/cli/src/version.ts), server.json, the MCP
 * server card, and the documentation pages that name the version to install
 * (DOC_VERSION_PINS in scripts/check-release.ts). The
 * other packages version on their own and are bumped by hand when their source
 * changes; scripts/check-release.ts, run here before anything is committed, fails
 * the release if one was changed without a bump or a dependent range was not moved.
 *
 * It does not tag. When the commit reaches main, publish.yml tags v<version> at the
 * commit that set packages/cli/package.json's version and publishes the packages,
 * the Docker image and the GitHub release (scripts/release-tag.ts). A tag made
 * here and pushed from a branch would release code before it was merged.
 */

import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { $ } from "bun";
import { addRelease, parseEntry, waitingFiles } from "./changelog.js";
import { DOC_VERSION_PINS } from "./check-release.js";

const level = process.argv[2];
if (level !== "major" && level !== "minor" && level !== "patch") {
  console.error("Usage: bun scripts/release.ts <major|minor|patch>");
  process.exit(1);
}

const pkg = JSON.parse(readFileSync("package.json", "utf-8"));
const [major, minor, patch] = pkg.version.split(".").map(Number);

const next = {
  major: `${major + 1}.0.0`,
  minor: `${major}.${minor + 1}.0`,
  patch: `${major}.${minor}.${patch + 1}`,
}[level];

const date = new Date().toISOString().slice(0, 10);

// What changed comes from the files in changelog/, written with each pull request.
const changes = waitingFiles(".");
const changelog = readFileSync("CHANGELOG.md", "utf-8");
if (changes.length === 0 && !/^## Unreleased/m.test(changelog)) {
  console.error("Nothing in changelog/ says what this release changes. changelog/README.md shows how to add it.");
  process.exit(1);
}
const entries = changes.map((path) => parseEntry(path, readFileSync(path, "utf-8")));
writeFileSync("CHANGELOG.md", addRelease(changelog, next, date, entries));
for (const path of changes) rmSync(path);

pkg.version = next;
writeFileSync("package.json", `${JSON.stringify(pkg, null, 2)}\n`);

// The CLI's own manifest, the version it stamps into --version and every
// manifest, and the MCP registry entry all follow the project version.
function setVersion(path: string, pattern: RegExp) {
  const text = readFileSync(path, "utf-8");
  if (!pattern.test(text)) throw new Error(`${path}: no match for ${pattern}`);
  writeFileSync(
    path,
    text.replace(pattern, (_match, before: string, after: string) => `${before}${next}${after}`),
  );
}
setVersion("packages/cli/package.json", /("version":\s*")[^"]+(")/);
setVersion("packages/cli/src/version.ts", /(REFRACT_VERSION = ")[^"]+(")/);
setVersion("server.json", /("version":\s*")[^"]+(",\s*"websiteUrl")/);
setVersion("server.json", /("identifier":\s*"@refract-org\/cli",\s*"version":\s*")[^"]+(")/);
setVersion(".well-known/mcp/server-card.json", /("version":\s*")[^"]+(")/);
setVersion("apps/docs/public/mcp/server-card.json", /("version":\s*")[^"]+(")/);
const citation = readFileSync("CITATION.cff", "utf-8");
const updatedCitation = citation
  .replace(/^version:\s*(?:"[^"]*"|\S+)/m, `version: "${next}"`)
  .replace(/^date-released:\s*(?:"[^"]*"|\S+)/m, `date-released: "${date}"`);
if (updatedCitation === citation) throw new Error("CITATION.cff: no version/date-released match");
writeFileSync("CITATION.cff", updatedCitation);

// The pages that tell a reader which CLI to install, or which one they describe.
for (const { path, pattern } of DOC_VERSION_PINS) {
  const text = readFileSync(path, "utf-8");
  if (!text.match(pattern)) throw new Error(`${path}: no match for ${pattern}`);
  writeFileSync(path, text.replace(pattern, next));
}
const docPaths = [...new Set(DOC_VERSION_PINS.map((pin) => pin.path))];

// Offline checks only: the registry comparison runs in publish.yml, at the point
// where npm's state is what matters.
await $`bun scripts/check-release.ts`;

// The saved review report records the CLI version, so a bump makes it stale and
// `bun run check:examples` would fail on the release commit.
await $`bun run build`;
await $`bun scripts/capture-review.ts`;

const tag = `v${next}`;
await $`git add package.json CHANGELOG.md changelog packages/cli/package.json packages/cli/src/version.ts server.json .well-known/mcp/server-card.json apps/docs/public/mcp/server-card.json CITATION.cff docs/examples/review.md docs/examples/review.json docs/examples/review-citations.md ${docPaths}`;
await $`git commit -m "chore: release ${tag}"`;

console.log(`\nCommitted ${tag}. Merging this commit to main releases it: publish.yml tags`);
console.log(`${tag} at the commit that set the version and publishes from there; do not push the tag yourself.`);
