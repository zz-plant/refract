import { spawnSync } from "node:child_process";
import type { TestProject } from "vitest/node";
import { LIVE } from "./live.js";

/**
 * Compiles the packages. Some tests start the CLI as a program, which runs packages/cli/dist, and
 * without this they would test the last build, or fail in a clone that has none.
 */
function build(): void {
  // CI runs the build before this suite; setting REFRACT_SKIP_BUILD avoids a
  // second compile while keeping local `bun run test` self-contained.
  if (process.env.REFRACT_SKIP_BUILD === "1") return;
  const { status, stdout, stderr } = spawnSync("bun", ["run", "build"], { encoding: "utf8" });
  if (status !== 0) throw new Error(`bun run build failed, so no tests ran.\n${stdout ?? ""}${stderr ?? ""}`);
}

/**
 * Runs once per suite run, before any file is collected.
 *
 * The notice lived in `describeLive` first, where it never appeared: vitest
 * suppresses console output from a file whose tests are all skipped, which is
 * every file the gate closes. A warning that only prints when it isn't needed
 * is worse than none — it reads as proof the gap is being reported.
 */
export function setup(project: TestProject): void {
  build();
  project.onTestsRerun(build);
  if (LIVE) {
    console.info("[live] REFRACT_TEST_LIVE=1 — MediaWiki API contract tests will hit the real API.");
    return;
  }
  console.info(
    "[live] MediaWiki API contract tests are skipped. They check that the client still parses\n" +
      "[live] what Wikipedia returns, which no fixture can stand in for. REFRACT_TEST_LIVE=1 runs them.",
  );
}
