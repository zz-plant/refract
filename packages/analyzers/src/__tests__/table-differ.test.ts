import { diffAllTemplateParams, diffTables, extractAllTemplates, extractTables } from "@refract-org/analyzers";
import { describe, expect, it } from "vitest";

describe("table-differ", () => {
  it("extracts and diffs MediaWiki wikitables with row additions, removals, and cell changes", () => {
    const before = `
{| class="wikitable"
|+ Planetary moons
! Body !! Moons !! Status
|-
| [[Earth]] || 1 || Planet
|-
| [[Pluto]] || 5 || Planet
|}
`;
    const after = `
{| class="wikitable"
|+ Planetary moons
! Body !! Moons !! Status
|-
| [[Earth]] || 1 || Planet
|-
| [[Pluto]] || 5 || Dwarf planet
|-
| [[Mars]] || 2 || Planet
|}
`;

    const beforeTables = extractTables(before);
    const afterTables = extractTables(after);
    expect(beforeTables).toHaveLength(1);
    expect(beforeTables[0].caption).toBe("Planetary moons");
    expect(beforeTables[0].headers).toEqual(["Body", "Moons", "Status"]);

    const changes = diffTables(beforeTables, afterTables);
    expect(changes).toContainEqual({
      kind: "cell_changed",
      tableKey: "Planetary moons",
      rowKey: "Pluto",
      column: "Status",
      before: "Planet",
      after: "Dwarf planet",
    });
    expect(changes).toContainEqual({
      kind: "row_added",
      tableKey: "Planetary moons",
      rowKey: "Mars",
      after: "Mars | 2 | Planet",
    });
  });

  it("extracts and diffs Markdown pipe tables", () => {
    const before = `| Metric | Value |\n| --- | --- |\n| Speed | 10ms |\n| Memory | 50MB |\n`;
    const after = `| Metric | Value |\n| --- | --- |\n| Speed | 4ms |\n`;

    const changes = diffTables(extractTables(before), extractTables(after));
    expect(changes).toEqual([
      {
        kind: "cell_changed",
        tableKey: "Metric | Value",
        rowKey: "Speed",
        column: "Value",
        before: "10ms",
        after: "4ms",
      },
      { kind: "row_removed", tableKey: "Metric | Value", rowKey: "Memory", before: "Memory | 50MB" },
    ]);
  });
});

describe("multi-instance template diffing", () => {
  it("detects parameter changes in the second occurrence of a repeated template", () => {
    const before = `{{cite web|title=First|url=https://a.example}}\n{{cite web|title=Second|url=https://b.example}}`;
    const after = `{{cite web|title=First|url=https://a.example}}\n{{cite web|title=Second updated|url=https://b.example}}`;

    const bInst = extractAllTemplates(before);
    const aInst = extractAllTemplates(after);
    expect(bInst).toHaveLength(2);
    expect(bInst.map((t) => t.instanceKey)).toEqual(["cite web#0", "cite web#1"]);

    const changes = diffAllTemplateParams(bInst, aInst);
    expect(changes).toEqual([
      {
        instanceKey: "cite web#1",
        templateName: "cite web",
        paramName: "title",
        oldValue: "Second",
        newValue: "Second updated",
      },
    ]);
  });
});
