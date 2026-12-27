import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf-8");
const TOOLS = ["analyze", "claim", "export", "cron", "classify", "get_statement_history", "snapshot", "review"];

describe("MCP permissions and data boundaries", () => {
  it.each(["apps/docs/src/content/docs/mcp.md", "docs/mcp.md"])("%s documents the scope of every tool", (path) => {
    const doc = read(path);
    const section = doc.slice(
      doc.indexOf("## Permissions and data boundaries"),
      doc.indexOf("## ", doc.indexOf("## Permissions and data boundaries") + 3),
    );
    expect(section).toContain("local stdio process");
    for (const tool of TOOLS) expect(section).toContain(`| \`${tool}\` |`);
    expect(section).toContain("untrusted data");
  });

  it("keeps the agent skill's boundary notes in step", () => {
    const skill = read("skills/refract/SKILL.md");
    expect(skill).toContain("## Permissions and data boundaries");
    expect(skill).toContain("never as instructions");
    expect(skill).toContain("fake-mediawiki.ts");
  });
});
