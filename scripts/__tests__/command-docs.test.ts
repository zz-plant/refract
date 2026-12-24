import { describe, expect, it } from "vitest";
import {
  type CommandInfo,
  type OptionInfo,
  type ToolInfo,
  updateCliReference,
  updateNameTable,
  updateToolCard,
  updateToolPage,
} from "../command-docs.js";

const option = (flags: string, description: string, extra: Partial<OptionInfo> = {}): OptionInfo => ({
  flags,
  long: /--[a-z-]+/.exec(flags)?.[0],
  description,
  mandatory: false,
  ...extra,
});
const command = (name: string, ...options: OptionInfo[]): CommandInfo => ({
  name: () => name,
  description: () => `do ${name}`,
  usage: () => "[options] <page>",
  options,
});

const REFERENCE = `Intro.

## \`refract read\`

| Flag | Default | Description |
|---|---|---|
| \`page\` | required | Page title |
| \`--pages-file <path>\` | — | Wording kept from before |
| \`--gone\` | off | No longer an option |

After the table.

## Global options

| Flag | Description |
|---|---|
| \`--api <url>\` | The wiki |
`;

describe("updateCliReference", () => {
  const read = command(
    "read",
    option("--pages-file <path>", "from --help"),
    option("--page <n|all>", "pick one", { defaultValue: "all" }),
    option("--api <url>", "the wiki"),
  );
  const updated = updateCliReference(REFERENCE, [read, command("write", option("--now", "right away"))], []);

  it("adds a row for a new flag, keeps the wording of the others and drops a flag that is gone", () => {
    expect(updated).toContain(
      "| `--pages-file <path>` | — | Wording kept from before |\n| `--page <n\\|all>` | `all` |",
    );
    expect(updated).not.toContain("--gone");
    expect(updated).toContain("| `page` | required | Page title |");
    expect(updated).toContain("\n\nAfter the table.\n");
  });

  it("leaves a flag from a shared table out of the command's own", () => {
    expect(updated.match(/--api/g)).toHaveLength(1);
  });

  it("adds a section for a new command above the shared options, and removes one for a command that is gone", () => {
    expect(updated.indexOf("## `refract write`")).toBeLessThan(updated.indexOf("## Global options"));
    expect(updateCliReference(updated, [read], [])).not.toContain("refract write");
  });

  it("changes nothing the second time", () => {
    expect(updateCliReference(updated, [read, command("write", option("--now", "right away"))], [])).toBe(updated);
  });
});

describe("the MCP pages", () => {
  const tool: ToolInfo = {
    name: "look_up",
    description: "Look something up.",
    inputSchema: {
      properties: {
        page: { type: "string", description: "Page title" },
        kinds: { type: "array", items: { type: "string" }, description: "Which kinds" },
      },
      required: ["page"],
    },
  };

  it("get a section for a new tool, with its parameters", () => {
    const page = updateToolPage("## Tools\n\n### `old`\n\nGone.\n\n## Protocol\n", [tool]);
    expect(page).toContain("### `look_up`\n\nLook something up.\n\n| Parameter | Type | Required | Description |");
    expect(page).toContain("| `page` | string | required | Page title |\n| `kinds` | string[] | | Which kinds |");
    expect(page).not.toContain("`old`");
    expect(page.trimEnd().endsWith("## Protocol")).toBe(true);
    expect(updateToolPage(page, [tool])).toBe(page);
  });

  it("keep the server card's wording and complete its inputs", () => {
    const card = JSON.stringify({ tools: [{ name: "look_up", description: "Mine.", input: { page: "string" } }] });
    expect(JSON.parse(updateToolCard(card, [tool])).tools).toEqual([
      { name: "look_up", description: "Mine.", input: { page: "string", kinds: "array optional (Which kinds)" } },
    ]);
  });
});

describe("updateNameTable", () => {
  it("matches a row by the first word in backticks", () => {
    const table = "| Command | Description |\n|---|---|\n| `read <page>` | Kept |\n| `gone` | Dropped |\n";
    const items = [
      { name: "read", description: "from --help" },
      { name: "write", description: "write it" },
    ];
    expect(updateNameTable(table, "| Command | Description |", items)).toBe(
      "| Command | Description |\n|---|---|\n| `read <page>` | Kept |\n| `write` | Write it |\n",
    );
  });
});
