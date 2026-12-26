import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Tests run each package's source, not its last build, and `vitest --changed` can follow an import
    // from one package into another. What a consumer gets from dist/ is covered by check:release.
    alias: [
      {
        find: /^@refract-org\/([a-z-]+)$/,
        replacement: fileURLToPath(new URL("./packages/$1/src/index.ts", import.meta.url)),
      },
    ],
  },
  test: {
    env: {
      // The performance budget allows for v8 instrumentation overhead when the
      // suite runs under --coverage.
      COVERAGE: process.argv.includes("--coverage") ? "1" : "",
    },
    globals: true,
    testTimeout: 30000,
    hookTimeout: 30000,
    // Prefixed with **/ so a nested node_modules is excluded too. Without it
    // only the root one matched, and the workspace links under
    // packages/*/node_modules/@refract-org/* made vitest discover the same
    // suites again through every dependent package: performance.test.ts ran
    // four times, and one failure was reported as four. Vitest's own default
    // is **/node_modules/**; naming `exclude` at all replaced it.
    exclude: ["**/node_modules/**", "**/.opencode/**", "**/.claude/**", "**/dist/**", "apps/**"],
    // Builds the packages, for the tests that start the compiled CLI, and prints
    // which tests the live gate skipped. The notice has to come from a global
    // hook: vitest discards console output from a file whose tests are all
    // skipped, which is every file the gate closes.
    globalSetup: ["./tests/support/global-setup.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "lcov"],
      include: ["packages/*/src/**/*.ts", "scripts/**/*.ts"],
      exclude: ["**/__tests__/**", "**/dist/**"],
      thresholds: {
        statements: 75,
        branches: 70,
        functions: 75,
        lines: 75,
      },
    },
  },
});
