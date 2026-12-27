import { readFileSync } from "node:fs";

/** Page titles from a batch file: one per line, blank lines and lines starting with "#" skipped. */
export function readPagesFile(path: string): string[] {
  return readFileSync(path, "utf-8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
}
