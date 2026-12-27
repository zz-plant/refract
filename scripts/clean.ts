/**
 * Removes compiled package output. Cross-platform replacement for `rm -rf packages/*\/dist`.
 *
 *   bun scripts/clean.ts
 */
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function cleanPackages(rootDir: string): string[] {
  const packagesDir = join(rootDir, "packages");
  const removed: string[] = [];
  for (const name of readdirSync(packagesDir)) {
    const dist = join(packagesDir, name, "dist");
    if (!existsSync(dist)) continue;
    rmSync(dist, { recursive: true, force: true });
    removed.push(`packages/${name}/dist`);
  }
  return removed;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const removed = cleanPackages(resolve(import.meta.dirname, ".."));
  console.log(removed.length > 0 ? `Removed ${removed.join(", ")}` : "No package dist directories to remove.");
}
