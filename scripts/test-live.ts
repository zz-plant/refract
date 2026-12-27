/**
 * Runs the live MediaWiki API contract tests (the same tests CI runs daily).
 * Cross-platform replacement for `REFRACT_TEST_LIVE=1 vitest run packages/ingestion`.
 */
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const binary = join(root, "node_modules", ".bin", process.platform === "win32" ? "vitest.cmd" : "vitest");
const { status } = spawnSync(binary, ["run", "packages/ingestion"], {
  cwd: root,
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, REFRACT_TEST_LIVE: "1" },
});
process.exitCode = status ?? 1;
