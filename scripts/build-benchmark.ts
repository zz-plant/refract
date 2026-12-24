/**
 * Exports the whole history of the ten benchmark pages in BENCHMARK.md as NDJSON events, one file a
 * page in benchmarks/, for `refract_eval` in clients/python to turn into evaluation records.
 *
 *   bun scripts/build-benchmark.ts     (needs `bun run build` first)
 *
 * It reads every revision of each page from Wikipedia, so it can take hours, and the busiest pages may
 * need more memory than you have. A page that fails, or gives no events, is reported and leaves no
 * file; the others are still written, the script exits 1, and the next run tries only what is missing.
 * For the published corpus, which covers a fixed window instead, see build-benchmark-corpus.sh.
 */

import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, renameSync, rmSync, statSync } from "node:fs";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The pages under "Standard benchmark pages" in BENCHMARK.md. */
export const PAGES = [
  "COVID-19",
  "Bitcoin",
  "GPT-4",
  "Climate_change",
  "Donald_Trump",
  "CRISPR",
  "COVID-19_pandemic",
  "Russia",
  "Tesla,_Inc.",
  "Earth",
];

const ROOT = fileURLToPath(new URL("..", import.meta.url));
// cli.js starts the command. index.js only defines it, so running that prints nothing and exits 0.
const CLI = resolve(ROOT, "packages/cli/dist/src/cli.js");

export function eventsFile(page: string): string {
  return `${page.replace(/[ ,]/g, "_")}.jsonl`;
}

/** Whether an earlier run wrote this file. An empty one is left over from a run that failed. */
export function isExported(path: string): boolean {
  return existsSync(path) && statSync(path).size > 0;
}

/**
 * Writes a page's events to `path`. The file takes that name only once `refract export` has succeeded
 * and printed something, so one that is there is whole.
 */
export async function exportPage(page: string, path: string, options: string[] = []): Promise<void> {
  const partial = `${path}.partial`;
  const output = openSync(partial, "w");
  try {
    const args = [CLI, "export", page, "--format", "ndjson", ...options];
    const child = spawn(process.execPath, args, { stdio: ["ignore", output, "inherit"] });
    const [code, signal] = await new Promise<[number | null, NodeJS.Signals | null]>((done, fail) => {
      child.on("error", fail);
      child.on("close", (...ended) => done(ended));
    });
    if (code !== 0) throw new Error(`refract export ${signal ? `was stopped by ${signal}` : `exited ${code}`}`);
    if (statSync(partial).size === 0) throw new Error("refract export printed no events");
    renameSync(partial, path);
  } finally {
    closeSync(output);
    rmSync(partial, { force: true });
  }
}

/** Exports each page that has no file in `dir` yet, and returns the pages that failed. */
export async function buildBenchmark(dir: string, pages = PAGES, options: string[] = []): Promise<string[]> {
  mkdirSync(dir, { recursive: true });
  const failed: string[] = [];
  for (const page of pages) {
    const path = resolve(dir, eventsFile(page));
    if (isExported(path)) {
      console.log(`  SKIP  ${page} (already exported)`);
      continue;
    }
    console.log(`  FETCH ${page}...`);
    try {
      await exportPage(page, path, options);
      console.log(`  DONE  ${page} → ${relative(process.cwd(), path)}`);
    } catch (error) {
      console.error(`  FAIL  ${page}: ${(error as Error).message}`);
      failed.push(page);
    }
  }
  return failed;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!existsSync(CLI)) {
    console.error("The compiled CLI is missing. Run `bun run build` first.");
    process.exit(1);
  }
  const failed = await buildBenchmark(resolve(ROOT, "benchmarks"));
  if (failed.length > 0) {
    console.error(
      `\n${failed.length} of ${PAGES.length} pages failed: ${failed.join(", ")}. Run this again to retry them.`,
    );
    process.exit(1);
  }
  console.log(`
All ${PAGES.length} pages exported. To list a page's claims and mark those first seen after a model's cutoff, from the
repository root:

  PYTHONPATH=clients/python/src python3 -c 'from refract_eval import build_leakage_benchmark; print(*build_leakage_benchmark("benchmarks/Earth.jsonl", cutoff="2024-06-01"), sep="\\n")'

BENCHMARK.md has the scoring and the submission format. Submissions go in benchmarks/submissions/.`);
}
