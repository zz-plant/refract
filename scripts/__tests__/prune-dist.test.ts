import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { pruneDist } from "../prune-dist.js";

const TSC = resolve("node_modules/.bin/tsc");

let dir: string;
const write = (path: string, text: string) => writeFileSync(join(dir, path), text);
const has = (path: string) => existsSync(join(dir, path));
const build = () => {
  const removed = pruneDist(dir);
  execFileSync(TSC, ["-b", dir]);
  return removed;
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "refract-prune-"));
  mkdirSync(join(dir, "src"));
  write(
    "tsconfig.json",
    JSON.stringify({
      compilerOptions: {
        module: "NodeNext",
        rootDir: ".",
        outDir: "dist",
        declaration: true,
        composite: true,
        types: [],
      },
      include: ["src"],
    }),
  );
  write("src/index.ts", "export const kept = 1;\n");
  write("src/extra.ts", "export const extra = 1;\n");
  build();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("pruneDist", () => {
  it("removes the compiled files of a deleted source, and only those", () => {
    expect(has("dist/src/extra.js")).toBe(true);
    rmSync(join(dir, "src/extra.ts"));
    expect(build().sort()).toEqual(["extra.d.ts", "extra.js"]);
    expect(has("dist/src/extra.js")).toBe(false);
    expect(has("dist/src/index.js")).toBe(true);
  });

  it("has a missing compiled file written again, which tsc alone does not do", () => {
    rmSync(join(dir, "dist/src/extra.js"));
    execFileSync(TSC, ["-b", dir]);
    expect(has("dist/src/extra.js")).toBe(false);
    build();
    expect(has("dist/src/extra.js")).toBe(true);
  });

  it("leaves an up-to-date build alone", () => {
    expect(build()).toEqual([]);
    expect(has("dist/tsconfig.tsbuildinfo")).toBe(true);
  });
});
