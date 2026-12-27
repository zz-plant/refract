/**
 * Turns the files in changelog/ into a release's section of CHANGELOG.md.
 *
 *   bun scripts/changelog.ts    # print the section the waiting files make
 *
 * changelog/README.md says how to write one. scripts/release.ts uses this to write the section, then
 * deletes the files.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const CHANGELOG_DIR = "changelog";
const HEADINGS = ["Added", "Changed", "Deprecated", "Removed", "Fixed", "Security"] as const;
type Heading = (typeof HEADINGS)[number];

export interface Entry {
  /** Text above the first heading. */
  intro: string;
  items: Partial<Record<Heading, string>>;
}

/** Reads one file's text. Throws, naming `source`, when it would not make sense in the changelog. */
export function parseEntry(source: string, text: string): Entry {
  const [intro, ...parts] = `\n${text.trim()}`.split(/\n### /);
  const items: Entry["items"] = {};
  for (const part of parts) {
    const [title, ...lines] = part.split("\n");
    const heading = HEADINGS.find((name) => name === title.trim());
    if (!heading) throw new Error(`${source}: "### ${title.trim()}" is not one of ${HEADINGS.join(", ")}`);
    if (items[heading]) throw new Error(`${source}: "### ${heading}" appears twice`);
    const body = lines.join("\n").trim();
    if (!body.startsWith("- ")) throw new Error(`${source}: "### ${heading}" needs a list item under it`);
    items[heading] = body;
  }
  if (/^#{1,2} /m.test(text)) throw new Error(`${source}: only ### headings belong here`);
  if (parts.length === 0) throw new Error(`${source}: needs a heading such as "### Fixed"`);
  return { intro: intro.trim(), items };
}

/** The entry files waiting in `root`, oldest name first. */
export function waitingFiles(root: string): string[] {
  const dir = join(root, CHANGELOG_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".md") && name !== "README.md")
    .sort()
    .map((name) => join(CHANGELOG_DIR, name));
}

/** The entries' text under one set of headings, without the version heading. */
export function mergeEntries(entries: readonly Entry[]): string {
  const sections = HEADINGS.map((heading) => ({
    heading,
    items: entries.map((entry) => entry.items[heading]).filter((body) => body !== undefined),
  })).filter(({ items }) => items.length > 0);
  return [
    ...entries.map((entry) => entry.intro).filter(Boolean),
    ...sections.map(({ heading, items }) => `### ${heading}\n${items.join("\n")}`),
  ].join("\n\n");
}

/**
 * `changelog` with a section for `version` above the others. A hand-written "## Unreleased" section
 * becomes part of the new one.
 */
export function addRelease(changelog: string, version: string, date: string, entries: readonly Entry[]): string {
  const unreleased = /^## Unreleased[^\n]*\n([\s\S]*?)(?=^## |$(?![\s\S]))/m;
  const written = unreleased.exec(changelog)?.[1].trim();
  const all = written ? [parseEntry("CHANGELOG.md's Unreleased section", written), ...entries] : entries;
  const rest = changelog.replace(unreleased, "");
  const at = rest.search(/^## /m);
  const [head, releases] = at === -1 ? [rest, ""] : [rest.slice(0, at), rest.slice(at)];
  const section = `## ${version} (${date})\n\n${mergeEntries(all)}\n`;
  return `${head.trimEnd()}\n\n${section}${releases ? `\n${releases}` : ""}`;
}

/** The body of `version`'s section in CHANGELOG.md, without its heading, or undefined. */
export function releaseNotes(changelog: string, version: string): string | undefined {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`^## ${escaped}(?:\\s.*)?$`, "m").exec(changelog);
  if (!match) return undefined;
  const after = changelog.slice(match.index + match[0].length).replace(/^\r?\n/, "");
  const next = /^## /m.exec(after);
  const body = (next ? after.slice(0, next.index) : after).trim();
  return body || undefined;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === "--release") {
    const version = args[1]?.replace(/^v/, "");
    if (!version) {
      console.error("Usage: bun scripts/changelog.ts --release <version>");
      process.exit(1);
    }
    const notes = releaseNotes(readFileSync("CHANGELOG.md", "utf8"), version);
    if (!notes) {
      console.error(`CHANGELOG.md has no section for ${version}`);
      process.exit(1);
    }
    console.log(notes);
  } else {
    const files = waitingFiles(".");
    if (files.length === 0) console.log("No changes are waiting for a release.");
    else console.log(mergeEntries(files.map((path) => parseEntry(path, readFileSync(path, "utf8")))));
  }
}
