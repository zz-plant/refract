/**
 * Runs the tests that a change can break, for `bun run check`.
 *
 *   bun scripts/test-changed.ts [base]
 *
 * `base` defaults to where this branch left main. Vitest follows imports from the changed files, but
 * a test can also depend on a file it reads or a program it starts, so these are added:
 *
 *   - everything in tests/, which reads the docs, the manifests and the examples
 *   - when a package changed, each test that uses the compiled packages in dist/
 *   - each test that names a changed file
 *
 * It is a shortcut while working. `bun run ci` runs every test.
 */

import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(import.meta.dirname, "..");

/** The repo's Vitest binary, so this works even when node_modules/.bin is not on PATH. */
function vitestCommand(): { command: string; shell: boolean } {
  const binary = join(ROOT, "node_modules", ".bin", process.platform === "win32" ? "vitest.cmd" : "vitest");
  return { command: binary, shell: process.platform === "win32" };
}

/** Tests that depend on a changed file in a way vitest cannot see from imports. */
export function indirectTests(tests: ReadonlyMap<string, string>, changed: readonly string[]): string[] {
  const packageChanged = changed.some((file) => /^packages\/[^/]+\/src\//.test(file));
  return [...tests]
    .filter(
      ([path, source]) =>
        path.startsWith("tests/") ||
        (packageChanged && source.includes("dist/src/")) ||
        changed.some((file) => source.includes(basename(file))),
    )
    .map(([path]) => path);
}

function git(...args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

/** The commit this branch left main at, or HEAD when there is no main to compare with. */
function branchPoint(): string {
  for (const main of ["origin/main", "main"]) {
    try {
      return git("merge-base", main, "HEAD");
    } catch {}
  }
  return "HEAD";
}

function vitestList(...args: string[]): string[] {
  const dir = mkdtempSync(join(tmpdir(), "refract-test-list-"));
  const path = join(dir, "files.json");
  const { command, shell } = vitestCommand();
  try {
    execFileSync(command, ["list", "--filesOnly", `--json=${path}`, ...args], {
      stdio: ["ignore", "ignore", "inherit"],
      shell,
    });
    const files = JSON.parse(readFileSync(path, "utf8")) as { file: string }[];
    return files.map(({ file }) => relative(process.cwd(), file));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function main(): void {
  const base = process.argv[2] ?? branchPoint();
  const changed = [git("diff", "--name-only", base), git("ls-files", "--others", "--exclude-standard")]
    .flatMap((list) => list.split("\n"))
    .filter(Boolean);
  if (changed.length === 0) {
    console.log("Nothing has changed since main, so there are no tests to pick. `bun run test` runs them all.");
    return;
  }

  const all = vitestList();
  const sources = new Map(all.map((path) => [path, readFileSync(path, "utf8")]));
  const picked = new Set([...vitestList("--changed", base), ...indirectTests(sources, changed)]);

  console.log(`Running ${picked.size} of ${all.length} test files. Run \`bun run ci\` before you open a pull request.`);
  const { command, shell } = vitestCommand();
  const { status } = spawnSync(command, ["run", ...picked], { stdio: "inherit", shell });
  process.exitCode = status ?? 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
