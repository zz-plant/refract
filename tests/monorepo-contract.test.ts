import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf-8");

describe("the Bun version", () => {
  it("is the same in mise.toml, the Dockerfile and every workflow that sets one up", () => {
    const pinned = read("mise.toml").match(/^bun = "(.+)"$/m)?.[1];
    const workflows = readdirSync(join(ROOT, ".github/workflows")).filter((name) =>
      read(join(".github/workflows", name)).includes("oven-sh/setup-bun"),
    );
    const versions = workflows.flatMap((name) =>
      [...read(join(".github/workflows", name)).matchAll(/bun-version: "(.+)"/g)].map((match) => [name, match[1]]),
    );
    expect(versions.length).toBeGreaterThanOrEqual(workflows.length);
    expect(versions.filter(([, version]) => version !== pinned)).toEqual([]);
    expect(read("Dockerfile").match(/^FROM oven\/bun:([0-9.]+)(?:@sha256:[0-9a-f]{64})?$/m)?.[1]).toBe(pinned);
  });
});

describe("the repository's address", () => {
  it("is zz-plant/refract everywhere but the changelog, which keeps what was true", () => {
    const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean);
    const old = /(?:github\.com|githubusercontent\.com|shields\.io\/[a-z/]+)\/refract-org\/refract(?![-\w])/;
    const naming = files.filter(
      (path) => path !== "CHANGELOG.md" && existsSync(join(ROOT, path)) && old.test(read(path)),
    );
    expect(naming).toEqual([]);
  });
});

describe("Refract Monorepo App Consolidation Contract (TDD Harness)", () => {
  it("contains apps/docs and apps/ui in the monorepo root", () => {
    expect(existsSync(join(ROOT, "apps", "docs"))).toBe(true);
    expect(existsSync(join(ROOT, "apps", "ui"))).toBe(true);
  });

  it("verifies apps/docs has a valid package manifest and build script", () => {
    const pkgPath = join(ROOT, "apps", "docs", "package.json");
    expect(existsSync(pkgPath)).toBe(true);
    const pkg = JSON.parse(readFileSync(pkgPath, "utf-8"));
    expect(pkg.name).toBe("refract-docs");
    expect(pkg.scripts?.build).toBeDefined();
  });

  it("verifies clients/python is the refract-py project", () => {
    const pyprojectPath = join(ROOT, "clients", "python", "pyproject.toml");
    expect(existsSync(pyprojectPath)).toBe(true);
    expect(readFileSync(pyprojectPath, "utf-8")).toMatch(/^name = "refract-py"$/m);
  });

  it("verifies apps/ui has a valid package manifest and build script", () => {
    const pkgPath = join(ROOT, "apps", "ui", "package.json");
    expect(existsSync(pkgPath)).toBe(true);
    const pkg = JSON.parse(readFileSync(pkgPath, "utf-8"));
    expect(pkg.name).toBe("refract-ui");
    expect(pkg.scripts?.build).toBeDefined();
  });
});
