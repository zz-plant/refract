/** Runtime checks and lazy loading for the optional SQLite dependency. */

/** True when the current runtime provides node:sqlite (Node 22.5+ or Bun 1.5+). */
export function supportsSqlite(): boolean {
  if (process.versions.bun) return true;
  const [major, minor] = process.versions.node.split(".").map(Number);
  return major > 22 || (major === 22 && minor >= 5);
}

/** A phrase naming the current runtime and what SQLite support needs. */
export function sqliteRuntimeRequirement(): string {
  return `needs Node.js 22.5 or later, or Bun (this process is Node.js ${process.versions.node})`;
}

/**
 * Import @refract-org/persistence lazily. Node 22 labels node:sqlite experimental
 * and prints a warning on first import; it is the only SQLite binding available
 * without a native dependency, so hide just that line while loading it.
 */
export async function loadPersistence(): Promise<typeof import("@refract-org/persistence")> {
  const originalEmitWarning = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    const message = typeof warning === "string" ? warning : warning.message;
    if (message.includes("SQLite is an experimental feature")) return;
    return (originalEmitWarning as (...args: unknown[]) => void).call(process, warning, ...rest);
  }) as typeof process.emitWarning;
  try {
    return await import("@refract-org/persistence");
  } finally {
    process.emitWarning = originalEmitWarning;
  }
}
