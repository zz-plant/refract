import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import type { Revision } from "@refract-org/evidence-graph";
import {
  GitRevisionSource,
  type RevisionSource,
  SnapshotDirectorySource,
  WaybackRevisionSource,
  XmlDumpRevisionSource,
} from "@refract-org/ingestion";

/**
 * Where revisions come from when not the wiki's API: a MediaWiki XML export
 * file (`--dump`), the Internet Archive's snapshots of the page (`--wayback`),
 * a file's history in a Git repository (`--git`), or a directory of dated
 * copies of a document (`--snapshots`).
 */
export type RevisionSourceSpec =
  | { kind: "dump"; path: string }
  | { kind: "wayback" }
  | { kind: "git"; repo: string }
  | { kind: "snapshots"; dir: string };

/** The source the `--dump`, `--wayback`, `--git` and `--snapshots` options name, if any; more than one is an error. */
export function revisionSourceFromOptions(opts: Record<string, unknown>): RevisionSourceSpec | undefined {
  const given: RevisionSourceSpec[] = [];
  if (opts.dump) given.push({ kind: "dump", path: opts.dump as string });
  if (opts.wayback) given.push({ kind: "wayback" });
  if (opts.git) given.push({ kind: "git", repo: opts.git as string });
  if (opts.snapshots) given.push({ kind: "snapshots", dir: opts.snapshots as string });
  if (given.length > 1) {
    throw new Error(
      `Use one of --dump, --wayback, --git and --snapshots, not ${given.map((g) => `--${g.kind}`).join(" and ")}.`,
    );
  }
  const spec = given[0];
  if (spec?.kind === "git" && !existsSync(resolve(spec.repo, ".git")) && !existsSync(resolve(spec.repo, "HEAD"))) {
    throw new Error(`--git: ${spec.repo} is not the top directory of a Git repository.`);
  }
  if (spec?.kind === "snapshots" && !(existsSync(spec.dir) && statSync(spec.dir).isDirectory())) {
    throw new Error(`--snapshots: ${spec.dir} is not a directory.`);
  }
  return spec;
}

/**
 * The URL whose snapshots `--wayback` reads: the page argument itself when it
 * is a URL, otherwise the article's URL on the wiki `--api` names
 * (en.wikipedia.org by default), with spaces as underscores.
 */
export function waybackTarget(page: string, apiUrl?: string): string {
  if (/^https?:\/\//i.test(page)) return page;
  const host = apiUrl ? new URL(apiUrl).host : "en.wikipedia.org";
  return `https://${host}/wiki/${encodeURIComponent(page.trim().replace(/ /g, "_")).replace(/%2F/g, "/")}`;
}

export interface SourceRange {
  /** Keep revisions with this ID or later. */
  fromRevId?: number;
  /** Keep revisions with this ID or earlier. */
  toRevId?: number;
  /** Keep revisions at or after this ISO timestamp. */
  since?: string;
  /** Keep at most this many: the latest with `newest`, the earliest otherwise. */
  limit?: number;
  newest?: boolean;
}

// One reader per dump file, so a batch over many pages reads the file once.
const dumpSources = new Map<string, XmlDumpRevisionSource>();

/**
 * The page's revisions from `spec`, oldest first, cut to `range` the way the
 * API path cuts them. A dump's revision IDs are the wiki's; a Wayback
 * snapshot's is its 14-digit timestamp, so both increase with time and
 * `fromRevId`/`toRevId` bound either.
 */
export async function readRevisionsFromSource(
  spec: RevisionSourceSpec,
  pageTitle: string,
  range: SourceRange = {},
  apiUrl?: string,
): Promise<Revision[]> {
  let source: RevisionSource;
  if (spec.kind === "dump") {
    // "-" is the dump on standard input, already decompressed: 7z x -so dump.7z | refract … --dump -
    const dump = dumpSources.get(spec.path) ?? new XmlDumpRevisionSource(spec.path === "-" ? process.stdin : spec.path);
    dumpSources.set(spec.path, dump);
    source = dump;
  } else if (spec.kind === "git") {
    // The page argument is the file's path in the repository. Each commit that
    // changed it is a revision, numbered 1, 2, ... oldest first.
    source = new GitRevisionSource({ repoPath: spec.repo, normalize: true });
  } else if (spec.kind === "snapshots") {
    // The page argument names a subdirectory of copies, or else the directory
    // itself holds them. Each file is a revision, dated by its name.
    source = new SnapshotDirectorySource({ baseDir: spec.dir, normalize: true });
  } else {
    source = new WaybackRevisionSource();
  }
  const target = spec.kind === "wayback" ? waybackTarget(pageTitle, apiUrl) : pageTitle;
  const since = range.since ? new Date(range.since) : undefined;

  // Each Wayback snapshot is a download, so with no ID bounds the limit is
  // applied while reading, latest first when the latest are wanted. A dump,
  // a repository and a directory are read whole and cut afterwards.
  const bounded = range.fromRevId !== undefined || range.toRevId !== undefined;
  const options =
    spec.kind === "wayback" && !bounded && range.limit !== undefined
      ? { start: since, limit: range.limit, direction: range.newest ? ("older" as const) : ("newer" as const) }
      : since
        ? { start: since }
        : undefined;

  const revisions: Revision[] = [];
  for await (const rev of source.revisions(target, options)) revisions.push(rev);
  const kept = revisions
    .filter((r) => range.fromRevId === undefined || r.revId >= range.fromRevId)
    .filter((r) => range.toRevId === undefined || r.revId <= range.toRevId)
    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime() || a.revId - b.revId);
  if (range.limit === undefined || kept.length <= range.limit) return kept;
  return range.newest ? kept.slice(-range.limit) : kept.slice(0, range.limit);
}
