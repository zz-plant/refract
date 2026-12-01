import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import type { Revision } from "@refract-org/evidence-graph";
import { documentFormatOf, normalizeDocument } from "./document-format.js";
import type { RevisionOptions, RevisionSource } from "./index.js";

/**
 * The time a snapshot's file name gives, as an ISO timestamp, or undefined
 * when it names none. `2026-01-15`, `2026-01-15T10:30:00Z` and the
 * `2026-01-15T10-30-00Z` form that file systems without `:` need are read;
 * a time with no zone is UTC. The last form threw before it was read here.
 */
export function snapshotTimestamp(fileName: string): string | undefined {
  const match = fileName.match(/(\d{4}-\d{2}-\d{2})(?:[T_](\d{2})[-:](\d{2})[-:](\d{2})(\.\d+)?Z?)?/);
  if (!match) return undefined;
  const [, day, hour, minute, second, fraction] = match;
  const iso = hour ? `${day}T${hour}:${minute}:${second}${fraction ?? ""}Z` : `${day}T00:00:00Z`;
  const time = new Date(iso);
  // A day the calendar lacks, such as 2026-02-30, would roll into March.
  if (Number.isNaN(time.getTime()) || time.toISOString().slice(0, 10) !== day) return undefined;
  return time.toISOString();
}

export interface SnapshotItem {
  timestamp: string;
  content: string;
  comment?: string;
  id?: number;
}

/**
 * Ingests revisions from a directory of timestamped snapshot files,
 * or an explicit list of snapshot records. Useful for versioned
 * document archives, public records, and time-stamped text files.
 */
export class SnapshotDirectorySource implements RevisionSource {
  private baseDir?: string;
  private inMemorySnapshots?: Map<string, SnapshotItem[]>;
  private normalize: boolean;

  /**
   * `normalize` puts each file's text in the form the analyzers read, by the
   * format its name gives (`documentFormatOf`): HTML and Markdown headings
   * become sections and their markup is dropped. Off by default, which reads
   * each file as it is. A `.gz` file is decompressed either way.
   */
  constructor(options: {
    baseDir?: string;
    snapshots?: Map<string, SnapshotItem[]> | Record<string, SnapshotItem[]>;
    normalize?: boolean;
  }) {
    this.baseDir = options.baseDir;
    this.normalize = options.normalize ?? false;
    if (options.snapshots) {
      if (options.snapshots instanceof Map) {
        this.inMemorySnapshots = options.snapshots;
      } else {
        this.inMemorySnapshots = new Map(Object.entries(options.snapshots));
      }
    }
  }

  async *revisions(pageTitle: string, options?: RevisionOptions): AsyncIterable<Revision> {
    const items: SnapshotItem[] = [];

    if (this.inMemorySnapshots?.has(pageTitle)) {
      items.push(...(this.inMemorySnapshots.get(pageTitle) ?? []));
    } else if (this.baseDir && existsSync(this.baseDir)) {
      // Look for files under baseDir or baseDir/pageTitle
      const targetDir = join(this.baseDir, pageTitle);
      const searchDir = existsSync(targetDir) && statSync(targetDir).isDirectory() ? targetDir : this.baseDir;

      try {
        const fileNames = readdirSync(searchDir)
          .filter((name) => !name.startsWith("."))
          .sort();

        let autoId = 1;
        for (const name of fileNames) {
          const fullPath = join(searchDir, name);
          const st = statSync(fullPath);
          if (st.isDirectory()) continue;

          // The time the file name gives (e.g. 2026-01-15_doc.txt), or else its
          // modification time, which a copy or a checkout does not keep.
          const timestamp = snapshotTimestamp(name) ?? st.mtime.toISOString();

          const raw = readFileSync(fullPath);
          const text = (name.toLowerCase().endsWith(".gz") ? gunzipSync(raw) : raw).toString("utf-8");
          const content = this.normalize ? normalizeDocument(text, documentFormatOf(name)) : text;
          items.push({
            id: autoId++,
            timestamp,
            content,
            comment: `Snapshot file: ${name}`,
          });
        }
      } catch {
        // Directory read error or non-existent
      }
    }

    // Sort chronologically
    items.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    let count = 0;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const tsDate = new Date(item.timestamp);

      if (options?.start && tsDate < options.start) continue;
      if (options?.end && tsDate > options.end) continue;

      const revId = item.id ?? i + 1;
      if (options?.startRevId && revId < options.startRevId) continue;
      if (options?.endRevId && revId > options.endRevId) continue;

      yield {
        revId,
        pageId: 1,
        pageTitle,
        timestamp: item.timestamp,
        comment: item.comment ?? "",
        content: item.content,
        size: item.content.length,
        minor: false,
      };

      count++;
      if (options?.limit && count >= options.limit) break;
    }
  }
}
