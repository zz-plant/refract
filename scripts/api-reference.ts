/**
 * The API reference for the published libraries, generated from their built declarations.
 *
 *   bun scripts/api-reference.ts           # write apps/docs/src/content/docs/api/<package>.md
 *   bun scripts/api-reference.ts --check   # fail when a page is stale or a value export has no doc comment
 *
 * It reads each package's dist/src/index.d.ts, follows its `export { … } from "./x.js"` lines to
 * the declaration files they name, and writes one page per package: every exported function,
 * class, constant, interface and type, with its doc comment and its declaration.
 *
 * It reads the .d.ts files rather than the sources because they are what a consumer gets from
 * npm: the signature on the page is the signature they compile against, and a doc comment that
 * did not survive the build is not there for them either. The installed TypeScript (7, the
 * native compiler) has no JavaScript API to ask, so the declarations are read as text. tsc's
 * declaration output is regular enough for that: one statement per export, `export declare`
 * before each value, and the doc comment directly above it.
 *
 * The pages are committed, and `--check` runs in `bun run ci` after the build, rather than being
 * generated in the docs build. The docs site's own workflow builds the site without building the
 * packages, so a generator there would read declarations that are not there.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
export const PACKAGES = ["evidence-graph", "ingestion", "analyzers"] as const;
const OUT_DIR = join(ROOT, "apps/docs/src/content/docs/api");

export type Kind = "function" | "class" | "const" | "interface" | "type" | "enum";

export interface ApiEntry {
  name: string;
  kind: Kind;
  /** The doc comment's text, without its delimiters and leading stars; "" when there is none. */
  doc: string;
  /** Each declaration of the name, as the .d.ts has it; a function with overloads has several. */
  declarations: string[];
  /** Set when the entry point re-exports the name from another package. */
  reexportedFrom?: string;
}

/** Statements of a declaration file, each with the doc comment directly above it, in order. */
export function statements(source: string): Array<{ doc: string; text: string }> {
  const out: Array<{ doc: string; text: string }> = [];
  let i = 0;
  let doc = "";
  const n = source.length;
  while (i < n) {
    const c = source[i];
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i++;
      continue;
    }
    if (source.startsWith("/**", i)) {
      const end = source.indexOf("*/", i + 3);
      doc = cleanDoc(source.slice(i + 3, end));
      i = end + 2;
      continue;
    }
    if (source.startsWith("/*", i)) {
      i = source.indexOf("*/", i + 2) + 2;
      continue;
    }
    if (source.startsWith("//", i)) {
      const end = source.indexOf("\n", i);
      i = end === -1 ? n : end + 1;
      continue;
    }
    const start = i;
    i = statementEnd(source, i);
    out.push({ doc, text: source.slice(start, i).trim() });
    doc = "";
  }
  return out;
}

/**
 * Where the statement starting at `from` ends: at a `;` outside brackets, or at the brace that
 * closes an interface, class or enum body. Strings and comments inside are skipped.
 */
function statementEnd(s: string, from: number): number {
  let depth = 0;
  let i = from;
  const head = s.slice(from, from + 200);
  const bodyDeclaration = /^(export\s+)?(declare\s+)?(abstract\s+)?(interface|class|enum)\b/.test(head);
  while (i < s.length) {
    const c = s[i];
    if (c === '"' || c === "'" || c === "`") {
      i = skipString(s, i);
      continue;
    }
    if (s.startsWith("/*", i)) {
      i = s.indexOf("*/", i + 2) + 2;
      continue;
    }
    if (s.startsWith("//", i)) {
      const end = s.indexOf("\n", i);
      i = end === -1 ? s.length : end;
      continue;
    }
    if (c === "{" || c === "(" || c === "[") depth++;
    else if (c === "}" || c === ")" || c === "]") {
      depth--;
      if (depth === 0 && c === "}" && bodyDeclaration) return i + 1;
    } else if (c === ";" && depth === 0) return i + 1;
    i++;
  }
  return s.length;
}

function skipString(s: string, from: number): number {
  const quote = s[from];
  let i = from + 1;
  while (i < s.length && s[i] !== quote) i += s[i] === "\\" ? 2 : 1;
  return i + 1;
}

function cleanDoc(raw: string): string {
  return raw
    .split("\n")
    .map((line) => line.replace(/^\s*\*\s?/, "").trimEnd())
    .join("\n")
    .trim();
}

const DECLARATION =
  /^export\s+(?:declare\s+)?(?:abstract\s+)?(function|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/;

/** The exports of an entry point, each traced to its declaration. */
export function collect(
  entryFile: string,
  read: (file: string) => string = (f) => readFileSync(f, "utf8"),
): ApiEntry[] {
  const entries = new Map<string, ApiEntry>();
  const cache = new Map<string, ReturnType<typeof statements>>();
  const parsed = (file: string) => {
    const cached = cache.get(file);
    if (cached) return cached;
    const result = statements(read(file));
    cache.set(file, result);
    return result;
  };

  // Not `declare`: Bun before 1.4 drops a statement starting `declare(` as a TypeScript ambient declaration.
  const declareExport = (file: string, exported: string, local: string) => {
    for (const { doc, text } of parsed(file)) {
      const m = DECLARATION.exec(text);
      if (!m || m[2] !== local) continue;
      const kind = (m[1] === "let" || m[1] === "var" ? "const" : m[1]) as Kind;
      const entry = entries.get(exported) ?? { name: exported, kind, doc: "", declarations: [] };
      entry.declarations.push(text.replace(/^export\s+declare\s+/, "").replace(/^export\s+/, ""));
      if (!entry.doc && doc) entry.doc = doc;
      entries.set(exported, entry);
    }
  };

  for (const { doc, text } of parsed(entryFile)) {
    const reexport = /^export\s+(type\s+)?\{([\s\S]*?)\}\s*from\s*["']([^"']+)["']/.exec(text);
    if (reexport) {
      const [, , list, from] = reexport;
      const names = list
        .split(",")
        .map((part) => part.trim().replace(/^type\s+/, ""))
        .filter(Boolean)
        .map((part) => {
          const [local, exported] = part.split(/\s+as\s+/);
          return { local: local.trim(), exported: (exported ?? local).trim() };
        });
      if (!from.startsWith(".")) {
        for (const { exported } of names) {
          entries.set(exported, { name: exported, kind: "const", doc: "", declarations: [], reexportedFrom: from });
        }
        continue;
      }
      const file = join(dirname(entryFile), from.replace(/\.js$/, ".d.ts"));
      for (const { local, exported } of names) declareExport(file, exported, local);
      continue;
    }
    const m = DECLARATION.exec(text);
    if (m) {
      const kind = (m[1] === "let" || m[1] === "var" ? "const" : m[1]) as Kind;
      const entry = entries.get(m[2]) ?? { name: m[2], kind, doc: "", declarations: [] };
      entry.declarations.push(text.replace(/^export\s+declare\s+/, "").replace(/^export\s+/, ""));
      if (!entry.doc && doc) entry.doc = doc;
      entries.set(m[2], entry);
    }
  }
  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const VALUE_KINDS: ReadonlySet<Kind> = new Set(["function", "class", "const"]);

/** Value exports (functions, classes, constants) whose declaration carries no doc comment. */
export function undocumented(entries: ApiEntry[]): string[] {
  return entries.filter((e) => !e.reexportedFrom && VALUE_KINDS.has(e.kind) && !e.doc).map((e) => e.name);
}

const SECTIONS: Array<[string, (e: ApiEntry) => boolean]> = [
  ["Functions", (e) => e.kind === "function"],
  ["Classes", (e) => e.kind === "class"],
  ["Constants", (e) => e.kind === "const" && !e.reexportedFrom],
  ["Interfaces and types", (e) => e.kind === "interface" || e.kind === "type" || e.kind === "enum"],
  ["Re-exported from other packages", (e) => Boolean(e.reexportedFrom)],
];

/** Text that Markdown would otherwise read as markup, outside code. */
function prose(text: string): string {
  return text.replace(/</g, "&lt;").replace(/\{/g, "&#123;").replace(/\}/g, "&#125;");
}

export function renderPage(pkg: string, version: string, entries: ApiEntry[]): string {
  // The docs site takes each page's description from its own opening text (tests/seo.test.ts).
  const summary = `Every export of @refract-org/${pkg} ${version}, with its declaration and doc comment, generated from the package's built type declarations.`;
  const lines = [
    "---",
    `title: "API: @refract-org/${pkg}"`,
    `description: "${summary}"`,
    "---",
    "",
    summary,
    "",
    `Generated by \`scripts/api-reference.ts\`; do not edit by hand. \`bun run ci\` fails when this page is stale. The [SDK guide](../sdk.md) shows how the pieces fit together.`,
    "",
  ];
  for (const [title, include] of SECTIONS) {
    const rows = entries.filter(include);
    if (!rows.length) continue;
    lines.push(`## ${title}`, "");
    for (const e of rows) {
      lines.push(`### ${e.name}`, "");
      if (e.reexportedFrom) {
        const target = e.reexportedFrom.replace("@refract-org/", "");
        lines.push(`Re-exported from [\`${e.reexportedFrom}\`](./${target}.md#${e.name.toLowerCase()}).`, "");
        continue;
      }
      if (e.doc) lines.push(prose(e.doc.replace(/^@\w+.*$/gm, "").trim()), "");
      lines.push("```ts", ...e.declarations, "```", "");
    }
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

function packageVersion(pkg: string): string {
  return JSON.parse(readFileSync(join(ROOT, "packages", pkg, "package.json"), "utf8")).version;
}

function main() {
  const check = process.argv.includes("--check");
  const problems: string[] = [];
  mkdirSync(OUT_DIR, { recursive: true });
  for (const pkg of PACKAGES) {
    const entry = join(ROOT, "packages", pkg, "dist/src/index.d.ts");
    if (!existsSync(entry)) {
      problems.push(`${pkg}: ${entry} is missing; run \`bun run build\` first`);
      continue;
    }
    const entries = collect(entry);
    const missing = undocumented(entries);
    if (missing.length) problems.push(`${pkg}: no doc comment on ${missing.join(", ")}`);
    const page = renderPage(pkg, packageVersion(pkg), entries);
    const out = join(OUT_DIR, `${pkg}.md`);
    if (check) {
      const current = existsSync(out) ? readFileSync(out, "utf8") : "";
      if (current !== page) problems.push(`${out} is stale; run \`bun scripts/api-reference.ts\``);
    } else {
      writeFileSync(out, page);
      console.log(`Wrote ${out}: ${entries.length} exports`);
    }
  }
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
