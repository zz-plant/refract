/**
 * Makes each package's dist/ match its src/ before `tsc -b` runs. `bun run build` calls it first.
 *
 *   bun scripts/prune-dist.ts
 *
 * tsc never deletes: compiled files outlive the source they came from, and an import of a deleted
 * file keeps resolving to the old build. tsc also trusts its record of the last build over the files
 * on disk, so a compiled file that has gone missing is not written again. Both are handled here:
 * leftovers are removed, and a package whose dist/ was wrong loses that record, so tsc rebuilds it.
 */

import { existsSync, readdirSync, rmSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const OUTPUT = /(?:\.d\.ts|\.js)(?:\.map)?$/;

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)));
}

/** Removes the compiled files in `packageDir` that no source file accounts for, and returns them. */
export function pruneDist(packageDir: string): string[] {
  const compiled = join(packageDir, "dist/src");
  // What tsc compiles: every .ts under src/ but declarations and tests (each package's tsconfig.json).
  const sources = new Set(
    filesUnder(join(packageDir, "src"))
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".d.ts") && !/(^|[\\/])__tests__[\\/]/.test(file))
      .map((file) => file.slice(0, -".ts".length)),
  );
  const outputs = filesUnder(compiled).filter((file) => OUTPUT.test(file));
  const leftover = outputs.filter((file) => !sources.has(file.replace(OUTPUT, "")));
  for (const file of leftover) rmSync(join(compiled, file));

  const present = new Set(outputs);
  const complete = [...sources].every((source) => present.has(`${source}.js`) && present.has(`${source}.d.ts`));
  if (leftover.length > 0 || !complete) rmSync(join(packageDir, "dist/tsconfig.tsbuildinfo"), { force: true });
  return leftover;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const packages = fileURLToPath(new URL("../packages", import.meta.url));
  for (const name of readdirSync(packages)) {
    const removed = pruneDist(join(packages, name));
    if (removed.length > 0) {
      console.log(`Removed ${removed.length} compiled files from packages/${name}/dist that have no source.`);
    }
  }
}
