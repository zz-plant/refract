import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { EvidenceEvent } from "@refract-org/evidence-graph";
import { expect, it } from "vitest";
import { describeLive } from "./support/live.js";

const ROOT = join(import.meta.dirname, "..");
const PAGE = readFileSync(join(ROOT, "apps/docs/src/content/docs/es/quickstart.md"), "utf8");

/** Runs the command the page gives for this subcommand, as the page gives it. */
function run(subcommand: string): string {
  const line = PAGE.split("\n").find((text) => text.startsWith(`refract ${subcommand} `));
  if (!line) throw new Error(`The page has no refract ${subcommand} command`);
  const args = [...line.replace(/ > \S+$/, "").matchAll(/"([^"]*)"|(\S+)/g)].map(([, quoted, bare]) => quoted ?? bare);
  return execFileSync(process.execPath, [join(ROOT, "packages/cli/dist/src/cli.js"), ...args.slice(1)], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
}

const events = (ndjson: string) =>
  ndjson
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as EvidenceEvent);

describeLive("the Spanish quick start's commands, run against Spanish Wikipedia", () => {
  it("analyze and export give the changes the page describes", () => {
    const found = events(run("analyze"));
    const added = found.filter(({ eventType }) => eventType === "sentence_first_seen");
    expect(added).toHaveLength(5);
    expect(PAGE).toContain(`«${added[0].after}»`);
    const [removed] = found.filter(({ eventType }) => eventType === "sentence_removed");
    expect(removed.before).toMatch(/^La emisión de la moneda esta repartida por todos los nodos de la red/);
    expect(found.some(({ eventType, section }) => eventType === "section_reorganized" && section === "(lead)")).toBe(
      true,
    );
    expect(events(run("export"))).toHaveLength(found.length);
  });

  it("snapshot finds the version the page names", () => {
    expect(run("snapshot")).toContain("Closest revision: 44892783");
  });

  it("claim finds where the text first appears", () => {
    expect(run("claim")).toContain("first seen, rev 44886577 → 44892783");
  });
});
