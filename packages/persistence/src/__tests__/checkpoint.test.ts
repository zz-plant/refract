import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("Persistence checkpoints (node:sqlite)", () => {
  it("saves, reads, updates, and deletes analysis checkpoints in SQLite", () => {
    const dir = mkdtempSync(join(tmpdir(), "refract-cp-"));
    try {
      const script = `
        import { Persistence } from "./packages/persistence/dist/src/index.js";
        const db = new Persistence({ dbPath: process.argv[1] });
        const initial = db.getCheckpoint("enwiki:Pluto:detailed") ?? null;
        const state1 = JSON.stringify({ version: 1, lastRevId: 100, seenSentenceHashes: ["abc"] });
        db.saveCheckpoint("enwiki:Pluto:detailed", "Pluto", 100, state1);
        const loaded1 = db.getCheckpoint("enwiki:Pluto:detailed");
        const state2 = JSON.stringify({ version: 1, lastRevId: 105, seenSentenceHashes: ["abc", "def"] });
        db.saveCheckpoint("enwiki:Pluto:detailed", "Pluto", 105, state2);
        const loaded2 = db.getCheckpoint("enwiki:Pluto:detailed");
        db.deleteCheckpoint("enwiki:Pluto:detailed");
        const afterDelete = db.getCheckpoint("enwiki:Pluto:detailed") ?? null;
        db.close();
        console.log(JSON.stringify({ initial, loaded1, loaded2, afterDelete }));
      `;
      const result = JSON.parse(execFileSync("bun", ["--eval", script, join(dir, "state.db")], { encoding: "utf8" }));
      expect(result.initial).toBeNull();
      expect(result.loaded1).toMatchObject({
        scopeKey: "enwiki:Pluto:detailed",
        pageTitle: "Pluto",
        lastRevId: 100,
      });
      expect(result.loaded1.updatedAt).toBeTruthy();
      expect(result.loaded2.lastRevId).toBe(105);
      expect(JSON.parse(result.loaded2.stateJson).seenSentenceHashes).toEqual(["abc", "def"]);
      expect(result.afterDelete).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
