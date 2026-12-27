import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const packagesDir = join(ROOT, "packages");

describe("published package manifests", () => {
  const packages = readdirSync(packagesDir).map((name) => ({
    name,
    dir: join(packagesDir, name),
    manifest: JSON.parse(readFileSync(join(packagesDir, name, "package.json"), "utf8")) as Record<string, unknown>,
  }));

  it("pins the package manager in the root manifest", () => {
    const root = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
      packageManager?: string;
    };
    expect(root.packageManager).toMatch(/^bun@\d+\.\d+\.\d+$/);
  });

  it.each(packages.filter(({ manifest }) => !manifest.private))(
    "$name exposes typed ESM exports with engines and public publish config",
    ({ dir, manifest }) => {
      const exports = manifest.exports as Record<string, unknown>;
      expect(exports?.["."]).toMatchObject({
        types: "./dist/src/index.d.ts",
        import: "./dist/src/index.js",
      });
      expect(exports?.["./package.json"]).toBe("./package.json");
      expect(manifest.sideEffects).toBe(false);
      // Persistence uses node:sqlite, which first shipped in Node 22.5; the CLI
      // itself and every other package still run on Node 20.
      expect(manifest.engines).toEqual({
        node: manifest.name === "@refract-org/persistence" ? ">=22.5.0" : ">=20.0.0",
      });
      expect(manifest.publishConfig).toEqual({ access: "public" });
      expect(existsSync(join(dir, "dist/src/index.js"))).toBe(true);
      expect(existsSync(join(dir, "dist/src/index.d.ts"))).toBe(true);
    },
  );
});
