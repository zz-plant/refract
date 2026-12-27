import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { atomicWriteJson } from "../atomic-write.js";

let dir: string | undefined;

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

describe("atomicWriteJson", () => {
  it("creates missing parent directories and writes readable JSON", () => {
    dir = mkdtempSync(join(tmpdir(), "refract-atomic-"));
    const path = join(dir, "nested", "state.json");
    atomicWriteJson(path, { a: 1 }, { mkdir: true });
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ a: 1 });
  });

  it("replaces an existing file without leaving a temp file behind", () => {
    dir = mkdtempSync(join(tmpdir(), "refract-atomic-"));
    const path = join(dir, "state.json");
    atomicWriteJson(path, { version: 1 });
    atomicWriteJson(path, { version: 2 });
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ version: 2 });
    expect(readdirSync(dir)).toEqual(["state.json"]);
  });
});
