import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collect, renderPage, statements, undocumented } from "../api-reference.js";

describe("statements", () => {
  it("keeps each statement whole with the doc comment above it", () => {
    const out = statements(`/** Adds. */
export declare function add(a: number, b: number): number;
export interface Shape {
    /** Its area. */
    area(): number;
    sides: { count: number };
}
// a line comment
export declare const ratio: { readonly x: "a;b" };
`);
    expect(out.map((s) => s.doc)).toEqual(["Adds.", "", ""]);
    expect(out[1].text).toContain("sides: { count: number };\n}");
    expect(out[2].text).toBe('export declare const ratio: { readonly x: "a;b" };');
  });
});

describe("collect", () => {
  it("follows re-exports to their declarations and reports value exports without a doc comment", () => {
    const dir = mkdtempSync(join(tmpdir(), "api-reference-"));
    try {
      writeFileSync(
        join(dir, "index.d.ts"),
        `export { add, sub as subtract } from "./math.js";
export type { Shape } from "./math.js";
export { redact } from "@refract-org/evidence-graph";
/** Inline. */
export declare const VERSION = "1";
`,
      );
      writeFileSync(
        join(dir, "math.d.ts"),
        `/** Adds two numbers. */
export declare function add(a: number, b: number): number;
export declare function add(a: string, b: string): string;
export declare function sub(a: number, b: number): number;
export interface Shape { sides: number; }
`,
      );
      const entries = collect(join(dir, "index.d.ts"));
      expect(entries.map((e) => [e.name, e.kind])).toEqual([
        ["add", "function"],
        ["redact", "const"],
        ["Shape", "interface"],
        ["subtract", "function"],
        ["VERSION", "const"],
      ]);
      expect(entries.find((e) => e.name === "add")?.declarations).toHaveLength(2);
      expect(entries.find((e) => e.name === "redact")?.reexportedFrom).toBe("@refract-org/evidence-graph");
      // An interface needs no doc comment; a function does, and a re-export is documented where it lives.
      expect(undocumented(entries)).toEqual(["subtract"]);

      const page = renderPage("demo", "1.0.0", entries);
      expect(page).toContain('description: "Every export of @refract-org/demo 1.0.0');
      expect(page).toContain("### add\n\nAdds two numbers.\n\n```ts\nfunction add(a: number, b: number): number;");
      expect(page).toContain("](./evidence-graph.md#redact)");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
