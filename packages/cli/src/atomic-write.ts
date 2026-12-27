import { randomUUID } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Write JSON through a sibling temp file and rename, so readers never see a partial file. */
export function atomicWriteJson(path: string, value: unknown, options: { mode?: number; mkdir?: boolean } = {}): void {
  if (options.mkdir) mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, {
      flag: "wx",
      ...(options.mode !== undefined ? { mode: options.mode } : {}),
    });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}
