import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

it("migrates an existing SQLite cache and retains parent and withheld-text metadata", () => {
  const dir = mkdtempSync(join(tmpdir(), "refract-cache-metadata-"));
  try {
    const script = `
      import {DatabaseSync} from "node:sqlite";
      import {Persistence} from "./packages/persistence/dist/src/index.js";
      const path = process.argv[1];
      const old = new DatabaseSync(path);
      old.exec("CREATE TABLE revisions (rev_id INTEGER PRIMARY KEY, page_id INTEGER, page_title TEXT, timestamp TEXT, comment TEXT, content TEXT, size INTEGER, minor INTEGER)");
      old.exec("INSERT INTO revisions VALUES (1,1,'Page','2025-01-01T00:00:00Z','','Original text',13,0)");
      old.close();
      const db = new Persistence({dbPath:path});
      db.insertRevisions([{revId:2,parentId:1,contentAvailable:false,pageId:1,pageTitle:'Page',timestamp:'2025-01-02T00:00:00Z',comment:'',content:'',size:0,minor:false}]);
      console.log(JSON.stringify(db.getRevisions('Page',{direction:'newer'})));
      db.close();
    `;
    const revisions = JSON.parse(execFileSync("bun", ["--eval", script, join(dir, "cache.db")], { encoding: "utf8" }));
    expect(revisions[0].parentId).toBeUndefined();
    expect(revisions[0].contentAvailable).toBeUndefined();
    expect(revisions[1]).toMatchObject({ parentId: 1, contentAvailable: false });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("retains which parts are hidden, and deletes revisions with their text", () => {
  const dir = mkdtempSync(join(tmpdir(), "refract-cache-hidden-"));
  try {
    const script = `
      import {Persistence} from "./packages/persistence/dist/src/index.js";
      const db = new Persistence({dbPath:process.argv[1]});
      const rev = (revId, extra) => ({revId,pageId:1,pageTitle:'Page',timestamp:'2025-01-0'+revId+'T00:00:00Z',comment:'c',content:'Text',size:4,minor:false,...extra});
      db.insertRevisions([rev(1),rev(2),rev(3)]);
      db.insertRevisions([rev(2,{comment:'',content:'',contentAvailable:false,hidden:['text','summary']})]);
      db.deleteRevisions([3, 99]);
      console.log(JSON.stringify(db.getRevisions('Page',{direction:'newer'})));
      db.close();
    `;
    const revisions = JSON.parse(execFileSync("bun", ["--eval", script, join(dir, "cache.db")], { encoding: "utf8" }));
    expect(revisions.map((r: { revId: number }) => r.revId)).toEqual([1, 2]);
    expect("hidden" in revisions[0]).toBe(false);
    expect(revisions[1]).toMatchObject({ hidden: ["text", "summary"], content: "", comment: "" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("reopens an existing cache idempotently", () => {
  const dir = mkdtempSync(join(tmpdir(), "refract-cache-reopen-"));
  try {
    const script = `
      import {Persistence} from "./packages/persistence/dist/src/index.js";
      const path = process.argv[1];
      const first = new Persistence({dbPath:path});
      first.insertRevisions([{revId:1,pageId:1,pageTitle:'Page',timestamp:'2025-01-01T00:00:00Z',comment:'',content:'Text',size:4,minor:false}]);
      first.close();
      const second = new Persistence({dbPath:path});
      second.insertRevisions([{revId:2,pageId:1,pageTitle:'Page',timestamp:'2025-01-02T00:00:00Z',comment:'',content:'More',size:4,minor:false}]);
      console.log(JSON.stringify(second.getRevisions('Page',{direction:'newer'})));
      second.close();
    `;
    const revisions = JSON.parse(execFileSync("bun", ["--eval", script, join(dir, "cache.db")], { encoding: "utf8" }));
    expect(revisions.map((revision: { revId: number }) => revision.revId)).toEqual([1, 2]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
