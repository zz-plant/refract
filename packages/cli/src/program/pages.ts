import { type Command, Option } from "commander";
import { parseRevisionId } from "../revision-option.js";
import { extractAuth, withGlobal } from "./options.js";

/** `linksearch`, `snapshot` and `drift`. */
export function addPageCommands(program: Command): void {
  // ── linksearch ──
  const linksearchCmd = program
    .command("linksearch <domain>")
    .description("list pages that link to a domain, one title per line, for --pages-file")
    .option("--subdomains", "also match subdomains (queries *.<domain> too)")
    .option("--namespace <n>", "namespace to search (default: 0, articles)", parseInt)
    .option("--limit <n>", "max links read per query (default: 10000)", parseInt)
    .option("-j, --json", "print pages with their matching URLs as JSON");
  withGlobal(linksearchCmd, false);
  linksearchCmd.action(async (domain, opts) => {
    const { runLinkSearch } = await import("../commands/linksearch.js");
    await runLinkSearch(
      domain,
      {
        subdomains: !!opts.subdomains,
        namespace: opts.namespace as number | undefined,
        maxLinks: opts.limit as number | undefined,
        apiUrl: opts.api as string | undefined,
        auth: extractAuth(opts),
      },
      { json: !!opts.json },
    );
  });

  // ── snapshot ──
  const snapshotCmd = program
    .command("snapshot <page>")
    .description("show what a page said on a date")
    .option(
      "--at <date>",
      "date (to the end of that day, UTC) or exact time (ISO 8601, e.g. 2024-01-15)",
      new Date().toISOString().slice(0, 10),
    )
    .addOption(
      new Option("--scope <scope>", "text to show: the lead, one --section, or the full page")
        .choices(["lead", "section", "full"])
        .default("full"),
    )
    .option("--section <heading>", "the section to show with --scope section, by its heading on that date")
    .option("--keep-reverted", "show the revision live at the date even if a later edit reverted it")
    .option(
      "--revision-limit <n>",
      "revisions read on each side of the date to find reverted states (default: 10)",
      parseInt,
    )
    .option("-c, --cache", "cache revisions in SQLite; needs Node.js 22.5+ or Bun");
  withGlobal(snapshotCmd);
  snapshotCmd.action(async (page, opts) => {
    const { runSnapshot } = await import("../commands/snapshot.js");
    await runSnapshot(
      page,
      opts.at as string,
      !!opts.cache,
      opts.api as string | undefined,
      opts.cacheDir as string | undefined,
      extractAuth(opts),
      {
        revisionLimit: opts.revisionLimit as number | undefined,
        scope: opts.scope as "lead" | "section" | "full",
        section: opts.section as string | undefined,
        keepReverted: !!opts.keepReverted,
      },
    );
  });

  // ── drift ──
  const driftCmd = program
    .command("drift <page>")
    .description("show signs that a page's rules or editing are shifting (constitutional drift)")
    .option("--from-revision <revId>", "start revision ID", parseRevisionId)
    .option("--to-revision <revId>", "end revision ID", parseRevisionId)
    .option("--revision-limit <n>", "max revisions to fetch (default: 500)", parseInt)
    .option("-f, --format <format>", "output format: ndjson, json, markdown", "ndjson");
  withGlobal(driftCmd);
  driftCmd.action(async (page, opts) => {
    const { runDrift } = await import("../commands/drift.js");
    await runDrift(page, {
      apiUrl: opts.api as string | undefined,
      auth: extractAuth(opts),
      revisionLimit: opts.revisionLimit as number | undefined,
      fromRevisionId: opts.fromRevision as number | undefined,
      toRevisionId: opts.toRevision as number | undefined,
      format: opts.format as "ndjson" | "json" | "markdown",
    });
  });
}
