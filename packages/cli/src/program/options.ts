/** Options that several commands take, and how their values are read. */
import type { AuthConfig } from "@refract-org/ingestion";
import type { Command } from "commander";
import type { RevisionSourceSpec } from "../commands/revision-source.js";
import { readPagesFile } from "../pages-file.js";
import { plural } from "../plural.js";
import { gray, red } from "../render.js";

export function withGlobal(cmd: Command, includeCacheDir = true): Command {
  cmd.option("--api <url>", "MediaWiki API base URL");
  if (includeCacheDir) cmd.option("--cache-dir <path>", "cache directory path");
  return cmd
    .option("--api-key <token>", "API key for bearer token auth")
    .option("--api-user <user>", "username for basic auth")
    .option("--api-password <pass>", "password for basic auth");
}

export function withAnalyzerConfig(cmd: Command): Command {
  return cmd
    .option("--config <path>", "JSON file with AnalyzerConfig overrides")
    .option("--similarity <n>", "Sentence matching threshold (0-1, default 0.8)")
    .option("--revert-patterns <path>", "File with revert regex patterns (one per line)")
    .option("--cluster-window <min>", "Edit cluster window in minutes (default 60)")
    .option("--spike-factor <n>", "Talk activity spike multiplier (default 3.0)")
    .option("--talk-window <fmt>", "Talk correlation window in days. Format: before/after e.g. 7/3")
    .option("--section-rename <mode>", "Section rename detection: exact | similarity | none");
}

export function extractAuth(opts: Record<string, unknown>): AuthConfig | undefined {
  const apiKey = opts.apiKey as string | undefined;
  const apiUser = opts.apiUser as string | undefined;
  const apiPassword = opts.apiPassword as string | undefined;
  // Namespaced so an unrelated OAUTH_CLIENT_ID/OAUTH_CLIENT_SECRET in the
  // environment — common on CI runners — is not read as Refract's. Under the
  // generic names they were sent as headers to whatever wiki was queried,
  // including Wikipedia when --api was not given.
  const oauthClientId = process.env.REFRACT_OAUTH_CLIENT_ID;
  const oauthClientSecret = process.env.REFRACT_OAUTH_CLIENT_SECRET;

  if (!apiKey && !apiUser && !apiPassword && !oauthClientId && !oauthClientSecret) return undefined;

  return { apiKey, apiUser, apiPassword, oauthClientId, oauthClientSecret };
}

export function withRevisionSource(cmd: Command): Command {
  return cmd
    .option(
      "--dump <path>",
      "read revisions from a MediaWiki XML export or dump instead of the API (.gz and .bz2 read as they are; - for standard input)",
    )
    .option("--wayback", "read the page's Internet Archive snapshots instead of the API (page title or URL)")
    .option(
      "--git <repo>",
      "read the history of a file in a Git repository instead of the API (page is the file's path)",
    )
    .option(
      "--snapshots <dir>",
      "read dated copies of a document from a directory instead of the API (page names a subdirectory)",
    );
}

/** The source --dump, --wayback, --git or --snapshots names, exiting when more than one is given. */
export async function sourceOrExit(opts: Record<string, unknown>): Promise<RevisionSourceSpec | undefined> {
  try {
    const { revisionSourceFromOptions } = await import("../commands/revision-source.js");
    return revisionSourceFromOptions(opts);
  } catch (error) {
    console.error(red(`Error: ${error instanceof Error ? error.message : String(error)}`));
    process.exit(1);
  }
}

/**
 * The titles a batch run reads, or undefined for a single page. Exits on a
 * page title given with --pages-file, on neither being given, and on --from or
 * --to with --pages-file: revision IDs belong to one page.
 */
export function batchTitles(
  command: string,
  page: string | undefined,
  opts: Record<string, unknown>,
): string[] | undefined {
  const pagesFile = opts.pagesFile as string | undefined;
  if (!pagesFile) {
    if (page) return undefined;
    console.error(red(`Error: give a page title or --pages-file`));
    console.error(gray(`  refract ${command} <page> [options]`));
    process.exit(1);
  }
  if (page) {
    console.error(red("Error: give a page title or --pages-file, not both"));
    process.exit(1);
  }
  if (opts.from !== undefined || opts.to !== undefined) {
    console.error(red("Error: --from and --to only work with a single page, so they can't be used with --pages-file"));
    process.exit(1);
  }
  const titles = readPagesFile(pagesFile);
  if (titles.length === 0) {
    console.error(red(`Error: no page titles in ${pagesFile}`));
    process.exit(1);
  }
  return titles;
}

/** Exit 2 when some pages of a batch failed, as `review` does for a page it could not read. */
export function exitOnFailedPages(failed: number): void {
  if (failed > 0) {
    console.error(red(`${plural(failed, "page")} failed.`));
    process.exitCode = 2;
  }
}
