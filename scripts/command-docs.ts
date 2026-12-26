/**
 * Keeps the pages that list commands, flags and MCP tools in step with the code. `bun run fix` runs it.
 *
 *   bun scripts/command-docs.ts    # add what is missing to the pages, and drop what is gone
 *
 * The code is the list: packages/cli/src/program/ for commands and flags, TOOLS in packages/mcp for
 * tools and their parameters. A flag or parameter that a page lacks gets a row with the text from
 * --help or the tool's schema, and a row for one that no longer exists goes. Rows already there keep
 * their wording, which often says more than --help has room for, so improve a new row by editing it.
 *
 * tests/cli-docs-contract.test.ts fails when running this would change a page.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { TOOLS } from "@refract-org/mcp";
import { program } from "../packages/cli/src/index.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** What this reads of a commander command, so a test can pass its own. */
export interface CommandInfo {
  name(): string;
  description(): string;
  usage(): string;
  options: readonly OptionInfo[];
}
export interface OptionInfo {
  flags: string;
  long?: string | null;
  description: string;
  mandatory: boolean;
  defaultValue?: unknown;
}
export interface ToolInfo {
  name: string;
  description: string;
  inputSchema: { properties: Record<string, ParameterInfo>; required?: readonly string[] };
}
export interface ParameterInfo {
  type: string;
  description?: string;
  enum?: readonly string[];
  items?: { type?: string };
}

/** Text for a table cell: a bare | would end it. */
const cell = (text: string) => text.replaceAll(/(?<!\\)\|/g, "\\|").replaceAll(/\s*\n\s*/g, " ");
const capitalized = (text: string) => text.replace(/^[a-z]/, (letter) => letter.toUpperCase());
/** Whether `text` names the flag, and not only a longer one that starts the same way. */
const mentions = (text: string, flag: string) => (text.match(/--[a-z][a-z0-9-]*/g) ?? []).some((name) => name === flag);

/** A Markdown page as the lines before its first matching heading, then one block per heading. */
function split(markdown: string, heading: RegExp, end: RegExp): { name?: string; lines: string[] }[] {
  const blocks: { name?: string; lines: string[] }[] = [{ lines: [] }];
  for (const line of markdown.split("\n")) {
    const match = heading.exec(line);
    if (match) blocks.push({ name: match[1], lines: [line] });
    else if (blocks[blocks.length - 1].name !== undefined && end.test(line)) blocks.push({ lines: [line] });
    else blocks[blocks.length - 1].lines.push(line);
  }
  return blocks;
}
/** Puts the blocks from `split` back together. */
const unsplit = (blocks: { lines: string[] }[]) => blocks.flatMap((block) => block.lines).join("\n");

/**
 * Updates the first table in `lines` whose header starts with `| <first> |`: drops the rows `isStale`
 * picks and adds `rows` below the rest. Without a table, one is added at the end of the block.
 */
function updateTable(lines: string[], header: string, isStale: (cell: string) => boolean, rows: string[]): string[] {
  const first = header.split("|")[1].trim();
  const start = lines.findIndex((line) => line.startsWith(`| ${first} |`));
  if (start === -1) {
    if (rows.length === 0) return lines;
    const rule = `|${"---|".repeat(header.split("|").length - 2)}`;
    return [...lines.join("\n").trimEnd().split("\n"), "", header, rule, ...rows, ""];
  }
  let end = start + 2;
  while (lines[end]?.startsWith("|")) end++;
  const kept = lines.slice(start + 2, end).filter((row) => !isStale(row.slice(2, row.search(/ (?<!\\)\|/))));
  return [...lines.slice(0, start + 2), ...kept, ...rows, ...lines.slice(end)];
}

function optionRow(option: OptionInfo): string {
  const standard = option.mandatory ? "required" : "—";
  const fallback = option.defaultValue === undefined ? standard : `\`${option.defaultValue}\``;
  return `| \`${cell(option.flags)}\` | ${fallback} | ${cell(capitalized(option.description))} |`;
}

/** The CLI reference with a section per command and a row per option, apart from those in a shared table. */
export function updateCliReference(
  markdown: string,
  commands: readonly CommandInfo[],
  globals: readonly OptionInfo[],
): string {
  const named = (options: readonly OptionInfo[]) => options.filter((option) => option.long);
  const blocks = split(markdown, /^## (?:`refract ([a-z]+)`|Global options|Analyzer options)$/, /^## /);
  const isShared = (block: { lines: string[] }) => /^## (Global|Analyzer) options$/.test(block.lines[0]);
  const shared = blocks
    .filter(isShared)
    .flatMap((block) => block.lines)
    .join("\n");

  const updated = blocks.flatMap((block) => {
    if (block.lines[0] === "## Global options") {
      const rows = named(globals)
        .filter((option) => option.long !== "--version" && !mentions(block.lines.join("\n"), option.long as string))
        .map((option) => `| \`${cell(option.flags)}\` | ${cell(capitalized(option.description))} |`);
      return [{ lines: updateTable(block.lines, "| Flag | Description |", () => false, rows) }];
    }
    if (block.name === undefined) return [block];
    const command = commands.find((candidate) => candidate.name() === block.name);
    if (!command) return [];
    const options = named(command.options);
    const text = block.lines.join("\n");
    const rows = options
      .filter((option) => !mentions(text, option.long as string) && !mentions(shared, option.long as string))
      .map(optionRow);
    const isStale = (flags: string) =>
      (flags.match(/--[a-z][a-z-]*/g) ?? []).some((flag) => !options.some((option) => option.long === flag));
    return [{ ...block, lines: updateTable(block.lines, "| Flag | Default | Description |", isStale, rows) }];
  });

  const missing = commands.filter((command) => !blocks.some((block) => block.name === command.name()));
  const at = updated.findIndex((block) => block.lines[0] === "## Global options");
  const sections = missing.map((command) => {
    const rows = named(command.options)
      .filter((option) => !mentions(shared, option.long as string))
      .map(optionRow);
    const lines = [
      `## \`refract ${command.name()}\``,
      "",
      `${capitalized(command.description())}.`,
      "",
      "```bash",
      `refract ${command.name()} ${command.usage()}`,
      "```",
      "",
    ];
    return { lines: updateTable(lines, "| Flag | Default | Description |", () => false, rows) };
  });
  updated.splice(at === -1 ? updated.length : at, 0, ...sections);
  return unsplit(updated);
}

/** A README table with a row per name: a new row gets the description, and a row for a name that is gone goes. */
export function updateNameTable(
  markdown: string,
  header: string,
  items: readonly { name: string; description: string }[],
): string {
  const lines = markdown.split("\n");
  const nameOf = (text: string) => /^`([a-z_]+)/.exec(text)?.[1];
  const listed = new Set(lines.filter((line) => line.startsWith("| `")).map((line) => nameOf(line.slice(2))));
  const rows = items
    .filter(({ name }) => !listed.has(name))
    .map(({ name, description }) => `| \`${name}\` | ${cell(capitalized(description))} |`);
  const isStale = (text: string) => !items.some(({ name }) => name === nameOf(text));
  return updateTable(lines, header, isStale, rows).join("\n");
}

function parameterRow(tool: ToolInfo, name: string): string {
  const parameter = tool.inputSchema.properties[name];
  const type = parameter.enum ? "enum" : parameter.type === "array" ? `${parameter.items?.type}[]` : parameter.type;
  const required = tool.inputSchema.required?.includes(name) ? " required " : " ";
  const values = parameter.enum ? `${parameter.enum.map((value) => `\`${value}\``).join(", ")}. ` : "";
  return `| \`${name}\` | ${type} |${required}| ${cell(`${values}${parameter.description ?? ""}`.trim())} |`;
}

/** An MCP page with a section per tool and a row per parameter. */
export function updateToolPage(markdown: string, tools: readonly ToolInfo[]): string {
  const header = "| Parameter | Type | Required | Description |";
  const blocks = split(markdown, /^### `([a-z_]+)`$/, /^#{1,3} /);
  const rowsFor = (tool: ToolInfo, listed: string) =>
    Object.keys(tool.inputSchema.properties)
      .filter((name) => !listed.includes(`| \`${name}\` |`))
      .map((name) => parameterRow(tool, name));
  const updated = blocks.flatMap((block) => {
    if (block.name === undefined) return [block];
    const tool = tools.find((candidate) => candidate.name === block.name);
    if (!tool) return [];
    const isStale = (text: string) => !(text.replaceAll("`", "") in tool.inputSchema.properties);
    return [{ ...block, lines: updateTable(block.lines, header, isStale, rowsFor(tool, block.lines.join("\n"))) }];
  });
  const missing = tools.filter((tool) => !blocks.some((block) => block.name === tool.name));
  const last = updated.map((block) => "name" in block && block.name !== undefined).lastIndexOf(true);
  const sections = missing.map((tool) => ({
    lines: updateTable([`### \`${tool.name}\``, "", tool.description, ""], header, () => false, rowsFor(tool, "")),
  }));
  updated.splice(last + 1, 0, ...sections);
  return unsplit(updated);
}

interface ToolCard {
  tools: { name: string; description: string; input: Record<string, string> }[];
}

/** The MCP server card with an entry per tool and each tool's inputs. */
export function updateToolCard(json: string, tools: readonly ToolInfo[]): string {
  const card = JSON.parse(json) as ToolCard;
  card.tools = tools.map((tool) => {
    const listed = card.tools.find((entry) => entry.name === tool.name);
    const input = Object.entries(tool.inputSchema.properties).map(([name, parameter]) => {
      const type = parameter.enum ? parameter.enum.join(" | ") : parameter.type;
      const optional = tool.inputSchema.required?.includes(name) ? "" : " optional";
      return [name, listed?.input[name] ?? `${type}${optional} (${parameter.description ?? name})`];
    });
    return {
      name: tool.name,
      description: listed?.description ?? tool.description,
      input: Object.fromEntries(input) as Record<string, string>,
    };
  });
  return `${JSON.stringify(card, null, 2)}\n`;
}

const COMMANDS = program.commands as readonly CommandInfo[];
const MCP_TOOLS = TOOLS as unknown as readonly ToolInfo[];

/** Each page this keeps, with the function that brings it up to date. */
export const PAGES: Record<string, (text: string) => string> = {
  "apps/docs/src/content/docs/cli.md": (text) =>
    updateCliReference(text, COMMANDS, program.options as readonly OptionInfo[]),
  "packages/cli/README.md": (text) =>
    updateNameTable(
      text,
      "| Command | Description |",
      COMMANDS.map((command) => ({ name: command.name(), description: command.description() })),
    ),
  "packages/mcp/README.md": (text) => updateNameTable(text, "| Tool | What it does |", MCP_TOOLS),
  "skills/refract/SKILL.md": (text) => updateNameTable(text, "| Tool | Purpose |", MCP_TOOLS),
  "docs/mcp.md": (text) => updateToolPage(text, MCP_TOOLS),
  "apps/docs/src/content/docs/mcp.md": (text) => updateToolPage(text, MCP_TOOLS),
  ".well-known/mcp/server-card.json": (text) => updateToolCard(text, MCP_TOOLS),
  "apps/docs/public/.well-known/mcp/server-card.json": (text) => updateToolCard(text, MCP_TOOLS),
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const [path, update] of Object.entries(PAGES)) {
    const file = join(ROOT, path);
    const before = readFileSync(file, "utf8");
    const after = update(before);
    if (after === before) continue;
    writeFileSync(file, after);
    console.log(`Updated ${path}`);
  }
}
