import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildConfig } from "../commands/analyze.js";

let dir: string | undefined;

function file(name: string, content: string): string {
  if (!dir) dir = mkdtempSync(join(tmpdir(), "refract-config-"));
  const path = join(dir, name);
  writeFileSync(path, content);
  return path;
}

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

describe("buildConfig", () => {
  it("merges a config file over defaults and accepts camelCase or snake_case keys", () => {
    const path = file(
      "config.json",
      JSON.stringify({
        section: { similarity_threshold: 0.5, renameDetection: "similarity" },
        talk_spike: { spike_factor: 7 },
        revert: { patterns: ["rv", "revert"] },
      }),
    );
    const config = buildConfig({ config: path });
    expect(config.section).toMatchObject({ similarityThreshold: 0.5, renameDetection: "similarity" });
    expect(config.talkSpike?.spikeFactor).toBe(7);
    expect(config.revert?.patterns?.map(String)).toEqual(["/rv/", "/revert/"]);
    expect(config.editCluster?.minSize).toBe(3);
  });

  it("lets explicit flags override the config file", () => {
    const path = file("config.json", JSON.stringify({ section: { similarityThreshold: 0.5 } }));
    const config = buildConfig({ config: path, similarity: "0.9" });
    expect(config.section?.similarityThreshold).toBe(0.9);
  });

  it("compiles patterns from a revert-patterns file", () => {
    const path = file("patterns.txt", "rv\n\nundo\n");
    const config = buildConfig({ revertPatterns: path });
    expect(config.revert?.patterns?.map(String)).toEqual(["/rv/", "/undo/"]);
  });

  it("names the file and line for unreadable, invalid or non-object input", () => {
    expect(() => buildConfig({ config: join(tmpdir(), "refract-missing-config.json") })).toThrow(
      /Couldn't read config file/,
    );
    const malformed = file("bad.json", "{not json");
    expect(() => buildConfig({ config: malformed })).toThrow(/Config file .*bad\.json is not valid JSON/);
    const array = file("array.json", "[]");
    expect(() => buildConfig({ config: array })).toThrow(/must contain a JSON object/);
    const badPattern = file("bad-patterns.txt", "ok\n[unclosed\n");
    expect(() => buildConfig({ revertPatterns: badPattern })).toThrow(
      /Invalid revert pattern on line 2 of .*bad-patterns/,
    );
  });
});
