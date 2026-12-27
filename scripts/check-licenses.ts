// Checks the licenses of installed dependencies against the repository's
// allow-list. Catches license drift in the lockfile before it reaches a release.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const STORE = join(ROOT, "node_modules", ".bun");

// Permissive licenses compatible with this AGPL-3.0 project, plus the few
// content/font licenses in the docs and build toolchain.
const ALLOWED = new Set([
  "0BSD",
  "Apache-2.0",
  "BlueOak-1.0.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "CC-BY-SA-4.0",
  "CC0-1.0",
  "(MIT OR CC0-1.0)",
  "ISC",
  "LGPL-3.0-or-later",
  "MIT",
  "MIT AND OFL-1.1",
  "MIT OR Apache-2.0",
  "MPL-2.0",
  "PSF-2.0",
  "WTFPL",
]);

export interface LicenseEntry {
  name: string;
  version: string;
  license: string;
}

export function readLicenses(storeDir = STORE): LicenseEntry[] {
  if (!existsSync(storeDir)) {
    throw new Error(`No installed dependencies at ${storeDir}; run bun install first.`);
  }
  const seen = new Map<string, LicenseEntry>();
  for (const entry of readdirSync(storeDir)) {
    const nodeModules = join(storeDir, entry, "node_modules");
    if (!existsSync(nodeModules)) continue;
    for (const name of readdirSync(nodeModules)) {
      const packageDirs = name.startsWith("@")
        ? readdirSync(join(nodeModules, name)).map((child) => join(nodeModules, name, child))
        : [join(nodeModules, name)];
      for (const dir of packageDirs) {
        const manifestPath = join(dir, "package.json");
        if (!existsSync(manifestPath)) continue;
        try {
          const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
            name?: string;
            version?: string;
            license?: string | { type?: string };
            licenses?: Array<{ type?: string }>;
            private?: boolean;
          };
          if (!manifest.name || manifest.name.startsWith("@refract-org/")) continue;
          if (manifest.private) continue;
          const license =
            typeof manifest.license === "string"
              ? manifest.license
              : typeof manifest.license?.type === "string"
                ? manifest.license.type
                : Array.isArray(manifest.licenses)
                  ? manifest.licenses
                      .map((item) => item.type ?? "")
                      .filter(Boolean)
                      .join(" OR ")
                  : "MISSING";
          const key = `${manifest.name}@${manifest.version ?? "?"}`;
          if (!seen.has(key)) {
            seen.set(key, {
              name: manifest.name,
              version: manifest.version ?? "?",
              license,
            });
          }
        } catch {
          // Ignore unreadable or partial package manifests.
        }
      }
    }
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const entries = readLicenses();
  const disallowed = entries.filter((entry) => !ALLOWED.has(entry.license));
  if (disallowed.length > 0) {
    for (const entry of disallowed) {
      console.error(`disallowed license: ${entry.name}@${entry.version} is ${entry.license}`);
    }
    console.error(`\n${disallowed.length} package(s) have a license outside the allow-list.`);
    process.exit(1);
  }
  console.log(`Checked ${entries.length} dependency licenses; all are in the allow-list.`);
}
