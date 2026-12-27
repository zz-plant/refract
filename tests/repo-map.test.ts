import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const map = JSON.parse(readFileSync(join(ROOT, "repo-map.json"), "utf8")) as {
  entrypoints: Record<string, string>;
  packages: Record<string, string>;
  apps: Record<string, string>;
  clients: Record<string, string>;
  workflows: Record<string, string>;
  commands: Record<string, string>;
  env: Record<string, string>;
  invariants: string[];
};

describe("machine-readable repo map", () => {
  it("points every entrypoint, package, app, client and workflow at a real path", () => {
    for (const group of [map.entrypoints, map.packages, map.apps, map.clients, map.workflows]) {
      for (const [name, path] of Object.entries(group)) {
        expect(existsSync(join(ROOT, path)), `${name}: ${path}`).toBe(true);
      }
    }
  });

  it("names only commands that exist in package.json", () => {
    const scriptsOf = (dir: string) =>
      (
        JSON.parse(readFileSync(join(ROOT, dir, "package.json"), "utf8")) as {
          scripts: Record<string, string>;
        }
      ).scripts;
    for (const [name, command] of Object.entries(map.commands)) {
      const cwd = /^bun run --cwd (\S+) (.+)$/.exec(command);
      const dir = cwd ? cwd[1] : "";
      const script = cwd ? cwd[2] : command.replace(/^bun run /, "");
      expect(scriptsOf(dir)[script], `${name}: ${command}`).toBeDefined();
    }
  });

  it("states the repository invariants", () => {
    expect(map.invariants.length).toBeGreaterThanOrEqual(3);
  });

  it("uses upper-case environment variable names", () => {
    for (const name of Object.keys(map.env)) {
      expect(name, name).toMatch(/^[A-Z][A-Z0-9_]*$/);
    }
  });
});
