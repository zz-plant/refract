import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CLI = join(process.cwd(), "packages/cli/dist/src/cli.js");

describe("export --format sqlite", () => {
  it("writes a SQLite file with the page's events", () => {
    const dir = mkdtempSync(join(tmpdir(), "refract-sqlite-export-"));
    try {
      const snaps = join(dir, "snaps");
      const out = join(dir, "events.db");
      execFileSync("mkdir", ["-p", snaps]);
      writeFileSync(join(snaps, "2026-01-01T00-00-00Z.md"), "# Policy\n\nThe rule applies to all staff.\n");
      writeFileSync(
        join(snaps, "2026-01-02T00-00-00Z.md"),
        "# Policy\n\nThe rule applies to all staff and contractors.\n",
      );
      const output = execFileSync(
        process.execPath,
        [CLI, "export", "Policy", "--snapshots", snaps, "--format", "sqlite"],
        { encoding: "buffer", stdio: ["ignore", "pipe", "pipe"] },
      );
      writeFileSync(out, output);

      const script = `
        import { DatabaseSync } from "node:sqlite";
        const db = new DatabaseSync(process.argv[1], { readOnly: true });
        const rows = db.prepare("SELECT page_title, event_type, json_payload FROM events").all();
        db.close();
        console.log(JSON.stringify(rows));
      `;
      const rows = JSON.parse(
        execFileSync(process.execPath, ["--input-type=module", "-e", script, out], { encoding: "utf8" }),
      ) as Array<{
        page_title: string;
        event_type: string;
        json_payload: string;
      }>;
      expect(rows.length).toBeGreaterThan(0);
      expect(rows[0].page_title).toBe("Policy");
      expect(JSON.parse(rows[0].json_payload)).toMatchObject({ pageTitle: "Policy" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
