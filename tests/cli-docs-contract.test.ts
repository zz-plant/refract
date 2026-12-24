import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PAGES } from "../scripts/command-docs.js";

const ROOT = join(import.meta.dirname, "..");

describe("the pages that list commands, flags and MCP tools match the code", () => {
  it.each(Object.entries(PAGES))("%s", (path, update) => {
    const lines = (text: string) => text.split("\n");
    const page = readFileSync(join(ROOT, path), "utf8");
    const updated = update(page);
    const missing = lines(updated).filter((line) => !lines(page).includes(line));
    const stale = lines(page).filter((line) => !lines(updated).includes(line));
    const advice = "run `bun run fix`, then improve the new rows if --help says too little";
    expect({ missing, stale }, advice).toEqual({ missing: [], stale: [] });
    expect(updated === page, advice).toBe(true);
  });
});
