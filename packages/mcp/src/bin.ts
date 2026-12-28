#!/usr/bin/env node
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

// The executable lives in @refract-org/cli (`refract mcp`). Use an installed
// copy when one is resolvable, and otherwise fetch it through npx so
// `npx -y @refract-org/mcp` works on its own.
const args = process.argv.slice(2);
let command: string;
let commandArgs: string[];
try {
  const require = createRequire(import.meta.url);
  const manifestPath = require.resolve("@refract-org/cli/package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { bin?: string | Record<string, string> };
  const bin = typeof manifest.bin === "string" ? manifest.bin : manifest.bin?.refract;
  if (!bin) throw new Error("no refract bin");
  command = process.execPath;
  commandArgs = [join(dirname(manifestPath), bin), "mcp", ...args];
} catch {
  command = process.platform === "win32" ? "npx.cmd" : "npx";
  // Name the package and the `refract` bin explicitly: npx cannot infer a bin
  // when a package has more than one distinct bin target.
  commandArgs = ["-y", "-p", "@refract-org/cli", "refract", "mcp", ...args];
}

const child = spawn(command, commandArgs, {
  stdio: "inherit",
  shell: process.platform === "win32" && command.endsWith(".cmd"),
});
child.on("error", (err) => {
  process.stderr.write(`refract-mcp: ${err.message}\n`);
  process.exit(1);
});
child.on("exit", (code) => process.exit(code ?? 1));
