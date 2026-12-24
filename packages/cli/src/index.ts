import { readFileSync } from "node:fs";
import type { InferenceBoundary } from "@refract-org/evidence-graph";
import {
  type AuthConfig,
  type ClientCredentials,
  DEFAULT_USER_AGENT,
  setDefaultClientCredentials,
  setDefaultMaxlag,
  setDefaultUserAgent,
  setWikimediaRequestsPerMinute,
} from "@refract-org/ingestion";
import { Argument, Command, Option } from "commander";
import { attributionLines, withAttribution } from "./attribution.js";
import { buildConfig, buildObservationReport, runAnalyze } from "./commands/analyze.js";
import { readPagesFile } from "./commands/batch.js";
import { runClaim, runClaimBatch } from "./commands/claim.js";
import { runCron } from "./commands/cron.js";
import { DelegationInputError, runDelegation, WHEN_RULES } from "./commands/delegation.js";
import type { DiffResult } from "./commands/diff.js";
import { runDiff } from "./commands/diff.js";
import { runDrift } from "./commands/drift.js";
import { runEval } from "./commands/eval.js";
import { runExplore } from "./commands/explore.js";
import { runBatchExport, runExport } from "./commands/export.js";
import { runField, runFieldBatch } from "./commands/field.js";
import { runInit } from "./commands/init.js";
import { runLinkSearch } from "./commands/linksearch.js";
import { runMcpServer } from "./commands/mcp.js";
import { acknowledgeReview, filterReviewEntries, observeReview, renderReview } from "./commands/review.js";
import { type RevisionSourceSpec, revisionSourceFromOptions } from "./commands/revision-source.js";
import { runSnapshot } from "./commands/snapshot.js";
import { runStream } from "./commands/stream.js";
import { runVerify } from "./commands/verify.js";
import { runVisualize } from "./commands/visualize.js";
import { runWatch } from "./commands/watch.js";
import { INFERENCE_BOUNDARIES, OpenAICompatibleProvider } from "./inference-provider.js";
import { plural } from "./plural.js";
import { bold, cyan, dim, formatEvent, gray, green, heading, red, success } from "./render.js";
import { parseRevisionId } from "./revision-option.js";
import { progressFormatFrom, type RunObservation, startRunObservation } from "./run-observer.js";
import { REFRACT_VERSION } from "./version.js";

function withGlobal(cmd: Command, includeCacheDir = true): Command {
  cmd.option("--api <url>", "MediaWiki API base URL");
  if (includeCacheDir) cmd.option("--cache-dir <path>", "cache directory path");
  return cmd
    .option("--api-key <token>", "API key for bearer token auth")
    .option("--api-user <user>", "username for basic auth")
    .option("--api-password <pass>", "password for basic auth");
}

function withAnalyzerConfig(cmd: Command): Command {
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

/**
 * The User-Agent the CLI sends. Wikimedia's User-Agent policy asks for whoever runs a client to
 * name it and give a contact, then the library: `--user-agent` or REFRACT_USER_AGENT gives the
 * first part, and Refract and its version follow. Without one, Refract's own name and contact.
 */
export function cliUserAgent(operator: string | undefined): string {
  const named = operator?.trim();
  if (!named) return DEFAULT_USER_AGENT.replace(/^Refract\/\S+/, `Refract/${REFRACT_VERSION}`);
  if (/[^\x20-\x7e]/.test(named)) {
    throw new Error(
      "The user agent takes printable ASCII only, such as: MyTool/1.0 (https://example.org/mytool; me@example.org)",
    );
  }
  return `${named} Refract/${REFRACT_VERSION}`;
}

/**
 * The OAuth 2 consumer to sign in with, from REFRACT_WIKI_CLIENT_ID and REFRACT_WIKI_CLIENT_SECRET,
 * with REFRACT_WIKI_TOKEN_URL for a wiki that is not Wikimedia's. Read from the environment only: a
 * flag would put the secret in the process listing. Undefined unless both the ID and the secret are set.
 */
export function clientCredentialsFromEnv(env: NodeJS.ProcessEnv = process.env): ClientCredentials | undefined {
  const clientId = env.REFRACT_WIKI_CLIENT_ID?.trim();
  const clientSecret = env.REFRACT_WIKI_CLIENT_SECRET?.trim();
  if (!clientId && !clientSecret) return undefined;
  if (!clientId || !clientSecret) {
    throw new Error("Set both REFRACT_WIKI_CLIENT_ID and REFRACT_WIKI_CLIENT_SECRET, or neither.");
  }
  const tokenUrl = env.REFRACT_WIKI_TOKEN_URL?.trim();
  return { clientId, clientSecret, ...(tokenUrl ? { tokenUrl } : {}) };
}

/** The requests a minute given by --requests-per-minute or REFRACT_REQUESTS_PER_MINUTE, if any. */
export function requestsPerMinuteFrom(given: string | undefined): number | undefined {
  if (given === undefined || given.trim() === "") return undefined;
  const perMinute = Number(given);
  if (!Number.isFinite(perMinute) || perMinute < 1) {
    throw new Error(`Requests per minute takes a number of 1 or more, not "${given}".`);
  }
  return perMinute;
}

/** The maxlag the CLI sends unless told otherwise: the value Wikimedia suggests for unattended tools. */
export const CLI_MAXLAG_SECONDS = 5;

/** The maxlag in seconds from --maxlag or REFRACT_MAXLAG, the CLI's default without one, or undefined for "off". */
export function maxlagFrom(given: string | undefined): number | undefined {
  if (given === undefined || given.trim() === "") return CLI_MAXLAG_SECONDS;
  if (given.trim().toLowerCase() === "off") return undefined;
  const seconds = Number(given);
  if (!Number.isFinite(seconds) || seconds < 1) {
    throw new Error(`--maxlag takes a number of seconds of 1 or more, or off, not "${given}".`);
  }
  return seconds;
}

const DOCS_URL = "https://zz-plant.github.io/refract/";

/** The arguments the current `cli()` call was given, for the run receipt. */
let runArgs: readonly string[] = [];
/** The run being observed, when --progress, --progress-file or --receipt asked for it. */
let observation: RunObservation | undefined;
let observationHandlersInstalled = false;

/** The value given by a flag or else an environment variable, with an empty string read as unset. */
function flagOrEnv(flag: string | undefined, env: string | undefined): string | undefined {
  const value = flag ?? env;
  return value === undefined || value.trim() === "" ? undefined : value;
}

/**
 * Ends the observed run however the process ends: a signal is recorded as an interruption, then
 * the process exits as it would have (130 for SIGINT, 143 for SIGTERM), and the `exit` handler
 * writes the final receipt. Installed only once a run is observed, so Ctrl-C is untouched
 * otherwise.
 */
function installObservationHandlers(): void {
  if (observationHandlersInstalled) return;
  observationHandlersInstalled = true;
  process.on("exit", (code) => observation?.finish(code));
  for (const [signal, code] of [
    ["SIGINT", 130],
    ["SIGTERM", 143],
  ] as const) {
    process.on(signal, () => {
      observation?.interrupt(signal);
      process.exit(code);
    });
  }
}

function startObservation(command: Command, opts: { progress?: string; progressFile?: string; receipt?: string }) {
  const progress = progressFormatFrom(flagOrEnv(opts.progress, process.env.REFRACT_PROGRESS));
  const progressFile = flagOrEnv(opts.progressFile, process.env.REFRACT_PROGRESS_FILE);
  const receipt = flagOrEnv(opts.receipt, process.env.REFRACT_RECEIPT);
  if (!progress && !progressFile && !receipt) return;
  observation = startRunObservation({ command: command.name(), argv: runArgs, progress, progressFile, receipt });
  installObservationHandlers();
}

export const program = new Command();

program
  .name("refract")
  .description("git log for Wikipedia: typed events for changes across MediaWiki revision histories")
  .version(REFRACT_VERSION)
  .option(
    "--user-agent <string>",
    'who is running this, sent to the wiki ahead of Refract\'s name: "MyTool/1.0 (https://example.org; me@example.org)" (or REFRACT_USER_AGENT)',
  )
  .option(
    "--requests-per-minute <n>",
    "requests a minute to Wikimedia's wikis, for an account allowed more than the default 180 (or REFRACT_REQUESTS_PER_MINUTE)",
  )
  .option(
    "--maxlag <seconds>",
    "pause while the wiki's databases are more than this far behind, or off (default 5; or REFRACT_MAXLAG)",
  )
  .option("--progress <format>", "print each step on stderr as it happens: text or ndjson (or REFRACT_PROGRESS)")
  .option("--progress-file <path>", "append each step to this file as NDJSON (or REFRACT_PROGRESS_FILE)")
  .option(
    "--receipt <path>",
    "write a run receipt: start, end, how far it got, why it stopped, API calls; a directory gets one file per run (or REFRACT_RECEIPT)",
  )
  .hook("preAction", (_program, command) => {
    const opts = command.optsWithGlobals() as {
      userAgent?: string;
      requestsPerMinute?: string;
      maxlag?: string;
      progress?: string;
      progressFile?: string;
      receipt?: string;
    };
    setDefaultUserAgent(cliUserAgent(opts.userAgent ?? process.env.REFRACT_USER_AGENT));
    setDefaultClientCredentials(clientCredentialsFromEnv());
    setWikimediaRequestsPerMinute(
      requestsPerMinuteFrom(opts.requestsPerMinute ?? process.env.REFRACT_REQUESTS_PER_MINUTE),
    );
    setDefaultMaxlag(maxlagFrom(opts.maxlag ?? process.env.REFRACT_MAXLAG));
    startObservation(command, opts);
  })
  .addHelpCommand("help [command]", "show help for a specific command")
  .addHelpText(
    "after",
    `
Start from your question:
  Changes since my last review?  refract review --pages-file pages.txt
  When did this text change?     refract claim <page> --text "<text>"
  What did the page say then?    refract snapshot <page> --at 2024-01-15
  Changes as data?               refract export <page> --format ndjson
  Connect an agent?              refract mcp

Try it offline: refract init
Docs: ${DOCS_URL}`,
  );

/**
 * Printed after the explorer starts as well as after the text summary: in a
 * terminal, `analyze` opens the explorer, and this block used to print only on
 * the path that does not, so a person at a terminal never saw it.
 */
function printNextSteps(page: string, inExplorer: boolean): void {
  const file = `${page.toLowerCase().replace(/\s+/g, "-")}-events.jsonl`;
  const steps: [string, string][] = [
    ...(inExplorer ? [] : ([["View in browser", `refract explore "${page}"`]] as [string, string][])),
    ["Track text", `refract claim "${page}" --text "exact phrase"`],
    ["See an earlier date", `refract snapshot "${page}" --at 2024-01-15`],
    ["Export as data", `refract export "${page}" --format ndjson > ${file}`],
    ["Review changes later", `refract review "${page}"`],
    ["Connect an agent", "refract mcp"],
    ["Full docs", DOCS_URL],
  ];
  console.log();
  console.log(dim("Next steps:"));
  for (const [label, command] of steps) {
    console.log(dim(`  ${label.padEnd(20)} → ${command}`));
  }
}

// ── init ──
program
  .command("init")
  .description("see a short example offline, using a made-up page")
  .option("-j, --json", "print the sample events as NDJSON")
  .action(async (opts) => {
    await runInit({ json: !!opts.json });
  });

// ── analyze ──
const analyzeCmd = program
  .command("analyze [page]")
  .description("list what changed in a page's edit history")
  .option("-d, --depth <depth>", "analysis depth: brief, detailed, forensic", "detailed")
  .option("--from <revId>", "start revision ID", parseRevisionId)
  .option("--to <revId>", "end revision ID", parseRevisionId)
  .option("--since <timestamp>", "read only from this time on (ISO 8601)")
  .option("-c, --cache", "cache revisions in SQLite (~/.wikihistory/refract.db); needs Bun and a source checkout")
  .option("--pages-file <path>", "analyze each page in this file (one title per line)")
  .option("--brief-limit <n>", "max revisions in brief mode (default: 20)", parseInt)
  .option("--batch-concurrency <n>", "max pages to analyze in parallel (default: 3)", parseInt)
  .option("-r, --report", "print a JSON report on the page (ObservationReport) instead of its events")
  .option("-j, --json", "print the events as JSON, one per line, instead of opening the browser view");
withGlobal(analyzeCmd);
withAnalyzerConfig(analyzeCmd);
withRevisionSource(analyzeCmd);
analyzeCmd.action(async (page, opts) => {
  const pagesFile = opts.pagesFile as string | undefined;
  const auth = extractAuth(opts);
  const source = sourceOrExit(opts);

  const config = buildConfig(opts);

  if (pagesFile) {
    const result = await runAnalyze(
      "",
      opts.depth as string,
      opts.from,
      opts.to,
      opts.since as string | undefined,
      !!opts.cache,
      opts.api as string | undefined,
      pagesFile,
      opts.cacheDir as string | undefined,
      auth,
      config,
      { source },
    );
    console.log(`\n${success(`Done. ${result.events.length} events in all.`)}`);
    return;
  }

  if (!page) {
    console.error(red("Error: give a page title, or --pages-file to analyze several pages"));
    console.error(gray("  refract analyze <page> [options]"));
    process.exit(1);
  }

  const analysis = await runAnalyze(
    page,
    opts.depth as string,
    opts.from,
    opts.to,
    opts.since as string | undefined,
    !!opts.cache,
    opts.api as string | undefined,
    undefined,
    opts.cacheDir as string | undefined,
    auth,
    config,
    { source },
  );

  const { events, revisions, coverage, attribution } = analysis;

  if (opts.report) {
    const pageId = revisions[0]?.pageId ?? 0;
    const report = buildObservationReport(page, pageId, events, revisions, attribution);
    console.log(JSON.stringify({ ...report, coverage }, null, 2));
    return;
  }

  if (opts.json) {
    for (const event of events) {
      console.log(JSON.stringify(withAttribution(event, attribution)));
    }
    return;
  }

  // Interactive mode: auto-launch web UI when stdout is a TTY and no --json flag
  const isInteractive = process.stdout.isTTY && !opts.json;
  if (isInteractive && events.length > 0) {
    await runExplore(
      page,
      8899,
      false,
      opts.api as string | undefined,
      auth,
      config,
      !!opts.cache,
      opts.depth as string,
      opts.since as string | undefined,
      { analysis },
    );
    printNextSteps(page, true);
    return;
  }

  console.log(heading("Analysis Results"));
  console.log(`  ${bold("Page:")}    ${page}`);
  console.log(`  ${bold("Events:")}  ${cyan(String(events.length))}`);
  if (opts.since) console.log(`  ${gray(`Since:   ${opts.since}`)}`);
  console.log();

  for (const event of events) {
    console.log(formatEvent(event));
  }

  if (events.length === 0) {
    console.log(
      gray(
        revisions.length < 2
          ? "  There's nothing to compare: Refract needs at least two revisions."
          : "  Refract found no changes to report in these revisions.",
      ),
    );
  }

  const credit = attributionLines(attribution);
  if (events.length > 0 && credit.length > 0) console.log(gray(`\n${credit.join("\n")}`));

  if (events.length > 0) printNextSteps(page, false);
});

// ── review ──
const reviewCmd = program
  .command("review [page]")
  .option("--sample", "try it offline on a made-up page")
  .description("see what changed on your pages since you last reviewed them")
  .option("--pages-file <path>", "review each page in this file (one title per line)")
  .option("--state-dir <path>", "where to keep your progress and saved reports (default ~/.refract/review)")
  .option("--from <id>", "revision to start comparing from; this doesn't mark it reviewed", parseRevisionId)
  .option("--limit <n>", "new revisions to read per page per run (default 200); run again for the rest", Number)
  .option("--ack <report-id>", "mark a saved report reviewed once you've read it (works offline)")
  .option("--format <format>", "markdown or json", "markdown")
  .option("--event-type <types>", "show only these event types, separated by commas")
  .option("--section <name>", "show only events in this section")
  .option("--text <text>", "show only events containing this text");
withGlobal(reviewCmd, false);
reviewCmd.action(async (page, opts) => {
  if (opts.ack) {
    if (page || opts.pagesFile || opts.from || opts.eventType || opts.text || opts.section || opts.sample) {
      throw new Error("--ack marks a whole saved report reviewed. Use it with --state-dir only.");
    }
    await acknowledgeReview(opts.ack, opts.stateDir);
    console.log(`Marked report ${opts.ack} reviewed. Edits made after it will show up in your next review.`);
    return;
  }
  if (!["markdown", "json"].includes(opts.format)) throw new Error("--format must be markdown or json.");
  const titles = opts.pagesFile
    ? readFileSync(opts.pagesFile, "utf8")
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("#"))
    : [];
  if (page) titles.push(page);
  const report = await observeReview(titles, {
    stateDir: opts.stateDir,
    sample: !!opts.sample,
    apiUrl: opts.api,
    auth: extractAuth(opts),
    from: opts.from,
    limit: opts.limit,
  });
  const filters = {
    eventTypes: opts.eventType
      ?.split(",")
      .map((type: string) => type.trim())
      .filter(Boolean),
    section: opts.section,
    text: opts.text,
  };
  if (opts.format === "json") {
    console.log(
      JSON.stringify(
        {
          ...report,
          view: {
            filters,
            pages: report.pages.map((p) => ({
              sourceKey: p.source.key,
              entries: filterReviewEntries(p.entries, filters),
            })),
          },
        },
        null,
        2,
      ),
    );
  } else console.log(renderReview(report, filters, opts.stateDir));
  if (report.pages.some((p) => p.status === "error" || p.status === "incomplete")) process.exitCode = 2;
});

function withRevisionSource(cmd: Command): Command {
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
function sourceOrExit(opts: Record<string, unknown>): RevisionSourceSpec | undefined {
  try {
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
function batchTitles(command: string, page: string | undefined, opts: Record<string, unknown>): string[] | undefined {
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
function exitOnFailedPages(failed: number): void {
  if (failed > 0) {
    console.error(red(`${plural(failed, "page")} failed.`));
    process.exitCode = 2;
  }
}

// ── claim ──
const claimCmd = program
  .command("claim [page]")
  .description("follow a sentence or phrase through a page's revisions")
  .option("-t, --text <text>", "the sentence or phrase to look for (required)")
  .option("--limit <n>", "max revisions to fetch (default: 50, or the whole range with --from and --to)", parseInt)
  .option("--from <revId>", "start revision ID", parseRevisionId)
  .option("--to <revId>", "end revision ID", parseRevisionId)
  .option("--pages-file <path>", "look for the text on each page in this file (one title per line)")
  .option("--batch-concurrency <n>", "max pages read at once with --pages-file (default: 3)", parseInt)
  .option("-j, --json", "print the result as JSON instead of text")
  .option("--sample <n>", "read n revisions spread across the history instead of consecutive ones", parseInt)
  .option("--locate", "where revisions were skipped, find the exact edit that made each change")
  .option("-c, --cache", "cache revisions in SQLite; needs Bun and a source checkout");
withGlobal(claimCmd);
withRevisionSource(claimCmd);
claimCmd.action(async (page, opts) => {
  const claimText = opts.text as string | undefined;
  if (!claimText) {
    console.error(red("Error: --text is required: give the sentence or phrase to look for"));
    process.exit(1);
  }
  const source = sourceOrExit(opts);
  const titles = batchTitles("claim", page, opts);
  if (titles && (opts.locate || opts.sample !== undefined)) {
    console.error(
      red("Error: --sample and --locate only work with a single page, so they can't be used with --pages-file"),
    );
    process.exit(1);
  }
  if (titles) {
    const { failed } = await runClaimBatch(
      titles,
      claimText,
      opts.api as string | undefined,
      extractAuth(opts),
      opts.limit as number | undefined,
      opts.batchConcurrency as number | undefined,
      { json: !!opts.json },
      source,
    );
    exitOnFailedPages(failed);
    return;
  }
  await runClaim(
    page,
    claimText,
    !!opts.cache,
    opts.api as string | undefined,
    opts.cacheDir as string | undefined,
    extractAuth(opts),
    opts.limit as number | undefined,
    { from: opts.from as number | undefined, to: opts.to as number | undefined, source },
    { json: !!opts.json, sample: opts.sample as number | undefined, locate: !!opts.locate },
  );
});

// ── field ──
const fieldCmd = program
  .command("field [page]")
  .description("follow an infobox field, or any template parameter, through a page's revisions")
  .option("-p, --param <name>", "parameter to follow (required), e.g. result")
  .option("--template <name>", "read the parameter only from this template, e.g. 'Infobox military conflict'")
  .option("--limit <n>", "max revisions to fetch (default: 50, or the whole range with --from and --to)", parseInt)
  .option("--from <revId>", "start revision ID", parseRevisionId)
  .option("--to <revId>", "end revision ID", parseRevisionId)
  .option("--pages-file <path>", "follow the field on each page in this file (one title per line)")
  .option("--batch-concurrency <n>", "max pages read at once with --pages-file (default: 3)", parseInt)
  .option("-j, --json", "print the result as JSON instead of text");
withGlobal(fieldCmd, false);
withRevisionSource(fieldCmd);
fieldCmd.action(async (page, opts) => {
  const param = opts.param as string | undefined;
  if (!param?.trim()) {
    console.error(red("Error: --param is required: give the field to follow, such as result"));
    process.exit(1);
  }
  const source = sourceOrExit(opts);
  const query = { param, template: opts.template as string | undefined };
  const titles = batchTitles("field", page, opts);
  if (titles) {
    const { failed } = await runFieldBatch(
      titles,
      query,
      opts.api as string | undefined,
      extractAuth(opts),
      opts.limit as number | undefined,
      opts.batchConcurrency as number | undefined,
      { json: !!opts.json },
      source,
    );
    exitOnFailedPages(failed);
    return;
  }
  await runField(
    page,
    query,
    opts.api as string | undefined,
    extractAuth(opts),
    opts.limit as number | undefined,
    { from: opts.from as number | undefined, to: opts.to as number | undefined, source },
    { json: !!opts.json },
  );
});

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
  .option("-c, --cache", "cache revisions in SQLite; needs Bun and a source checkout");
withGlobal(snapshotCmd);
snapshotCmd.action(async (page, opts) => {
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
  await runDrift(page, {
    apiUrl: opts.api as string | undefined,
    auth: extractAuth(opts),
    revisionLimit: opts.revisionLimit as number | undefined,
    fromRevisionId: opts.fromRevision as number | undefined,
    toRevisionId: opts.toRevision as number | undefined,
    format: opts.format as "ndjson" | "json" | "markdown",
  });
});

// ── export ──
const exportCmd = program
  .command("export [page]")
  .description("print a page's changes as JSON, CSV, HTML or Parquet")
  .option("-f, --format <format>", "output format: json, csv, ndjson, html, parquet", "json")
  .option("--bundle", "print an evidence bundle with a SHA-256 hash of its contents")
  .option("--manifest", "print a replay manifest that lists every hash")
  .option("--proof", "print a bundle with Merkle proofs that refract verify can check")
  .option("--sign-key <path>", "sign the --proof bundle's manifest hash with this Ed25519 private key (PEM)")
  .option("--from <revId>", "start revision ID", parseRevisionId)
  .option("--to <revId>", "end revision ID", parseRevisionId)
  .option("--since <timestamp>", "read only from this time on (ISO 8601)")
  .option("--flatten", "flatten nested fields into flat columns (for csv format)")
  .option("--pages-file <path>", "export each page in this file (one title per line) as NDJSON with pageTitle added")
  .option("--batch-concurrency <n>", "max pages analyzed at once with --pages-file (default: 3)", parseInt);
withGlobal(exportCmd);
withAnalyzerConfig(exportCmd);
withRevisionSource(exportCmd);
exportCmd.action(async (page, opts) => {
  const config = buildConfig(opts);
  const source = sourceOrExit(opts);
  const titles = batchTitles("export", page, opts);
  if (titles) {
    if (opts.format !== "ndjson" || opts.bundle || opts.manifest || opts.proof) {
      console.error(
        red("Error: --pages-file writes NDJSON; pass --format ndjson, without --bundle, --manifest or --proof"),
      );
      process.exit(1);
    }
    const { failed } = await runBatchExport(titles, {
      apiUrl: opts.api as string | undefined,
      auth: extractAuth(opts),
      config,
      since: opts.since as string | undefined,
      concurrency: opts.batchConcurrency as number | undefined,
      source,
    });
    exitOnFailedPages(failed);
    return;
  }
  await runExport(
    page,
    opts.format as string,
    opts.api as string | undefined,
    !!opts.bundle,
    extractAuth(opts),
    !!opts.manifest,
    config,
    !!opts.flatten,
    !!opts.proof,
    opts.from as number | undefined,
    opts.to as number | undefined,
    opts.since as string | undefined,
    source,
    opts.signKey as string | undefined,
  );
});

// ── verify ──
const verifyCmd = program
  .command("verify <bundlePath>")
  .description("check a verification bundle's events, manifest hash, Merkle root and inclusion proofs")
  .option("--html <outPath>", "also write the result as an HTML receipt")
  .option("--public-key <path>", "require a signature made with this Ed25519 public key (PEM)");
verifyCmd.action(async (bundlePath, opts) => {
  await runVerify(bundlePath, opts.html as string | undefined, opts.publicKey as string | undefined);
});

// ── delegation ──
// The operator supplies every judgment: what the receiving system calls this,
// what assumption is at stake, and which events count. None has a default.
const delegationCmd = program
  .command("delegation <page>")
  .description("write STD-07 discrepancy records for another system to read")
  .requiredOption("--subject <id>", "the receiving system's own ID for what these records are about")
  .requiredOption("--expected <clause>", "the assumption these changes would break")
  .requiredOption("--when <rule>", `which events count: ${Object.keys(WHEN_RULES).join(", ")}`)
  .option("-s, --section <name>", "only events in this section")
  .option("-o, --out <file>", "write to a file instead of stdout");
withGlobal(delegationCmd);
withAnalyzerConfig(delegationCmd);
delegationCmd.action(async (page, opts) => {
  try {
    await runDelegation(page, {
      subject: opts.subject as string,
      expected: opts.expected as string,
      when: opts.when as string,
      section: opts.section as string | undefined,
      out: opts.out as string | undefined,
      apiUrl: opts.api as string | undefined,
      auth: extractAuth(opts),
      config: buildConfig(opts),
    });
  } catch (error) {
    if (error instanceof DelegationInputError) {
      console.error(error.message);
      process.exitCode = 2;
      return;
    }
    throw error;
  }
});

// ── watch ──
const watchCmd = program
  .command("watch <page>")
  .description("keep checking a page and print new edits as they come in")
  .option("-s, --section <name>", "watch a specific section only")
  .option("-i, --interval <ms>", "how often to check, in ms (default: 60000)", parseInt);
withGlobal(watchCmd);
watchCmd.action(async (page, opts) => {
  await runWatch(
    page,
    opts.section as string | undefined,
    opts.api as string | undefined,
    opts.interval as number | undefined,
    extractAuth(opts),
  );
});

// ── stream ──
const streamCmd = program
  .command("stream [page]")
  .description("print Wikipedia edits as they happen (from EventStreams)")
  .option("--wiki <wiki>", "wiki to stream (e.g., enwiki, dewiki)", "enwiki");
withGlobal(streamCmd);
streamCmd.action(async (page, opts) => {
  await runStream(page as string | undefined, opts.wiki as string | undefined);
});

// ── cron ──
const cronCmd = program
  .command("cron <pages-file>")
  .description("check a list of pages once, for a scheduled job (exits 1 if there are new events)")
  .option("-i, --interval <hours>", "how many hours to look back (default: since the last run)", parseInt)
  .option("--notify-slack", "send a Slack message when pages change (set SLACK_WEBHOOK_URL)")
  .option("--notify-email", "send an email when pages change (set SMTP_TO)")
  .option("--notify-webhook <url>", "POST the changes to this URL when pages change");
withGlobal(cronCmd);
cronCmd.action(async (pagesFile, opts) => {
  const notifyConfig = {
    slack: !!opts.notifySlack,
    email: !!opts.notifyEmail,
    webhookUrl: opts.notifyWebhook as string | undefined,
  };
  const hasNotify = notifyConfig.slack || notifyConfig.email || notifyConfig.webhookUrl;

  const result = await runCron(
    pagesFile,
    opts.interval as number | undefined,
    opts.api as string | undefined,
    opts.cacheDir as string | undefined,
    hasNotify ? notifyConfig : undefined,
    extractAuth(opts),
  );
  if (result.totalNewEvents > 0) {
    observation?.expectExit(1, `${result.totalNewEvents} new events`);
    process.exit(1);
  }
});

// ── visualize ──
const visualizeCmd = program
  .command("visualize <page>")
  .description("draw a page's changes as a Mermaid or DOT diagram")
  .option("-f, --format <format>", "output format: mermaid, dot", "mermaid")
  .option("--all", "include every event type (default: sentence changes only)");
withGlobal(visualizeCmd);
visualizeCmd.action(async (page, opts) => {
  await runVisualize(page, opts.format as string, !!opts.all, opts.api as string | undefined, extractAuth(opts));
});

// ── explore ──
const exploreCmd = program
  .command("explore <page>")
  .description("open a page's history in your browser, with a timeline, event table and diffs")
  .option("-p, --port <n>", "server port (default: 8899)", parseInt)
  .option("--no-open", "don't open browser automatically")
  .option("--from <revId>", "start revision ID", parseRevisionId)
  .option("--to <revId>", "end revision ID", parseRevisionId)
  .option("--since <timestamp>", "start timestamp")
  .option("--depth <depth>", "brief, detailed, forensic", "detailed")
  .option("-c, --cache", "reuse cached revisions when --from and --to are both given; needs Bun and a source checkout");
withGlobal(exploreCmd);
withAnalyzerConfig(exploreCmd);
exploreCmd.action(async (page, opts) => {
  const config = buildConfig(opts);
  await runExplore(
    page,
    opts.port ?? 8899,
    opts.open === false,
    opts.api as string | undefined,
    extractAuth(opts),
    config,
    !!opts.cache,
    opts.depth,
    opts.since,
    { fromRevId: opts.from, toRevId: opts.to, cacheDir: opts.cacheDir },
  );
});

// ── diff ──
const diffCmd = program
  .command("diff <topic>")
  .description("compare how two or more wikis cover the same topic")
  .requiredOption("--wiki-a <url>", "first wiki API URL")
  .requiredOption("--wiki-b <url>", "second wiki API URL")
  .option("--wiki-c <url>", "third wiki API URL (optional)")
  .option("--wiki-d <url>", "fourth wiki API URL (optional)")
  .option("--wiki-e <url>", "fifth wiki API URL (optional)")
  .option("--wiki-f <url>", "sixth wiki API URL (optional)")
  .option("-d, --depth <depth>", "analysis depth: brief, detailed, forensic", "detailed")
  .option("--detect-borrowing", "look for text the wikis share")
  .option(
    "--title <label=title>",
    "the page's title on one wiki, e.g. 'b=Каллас, Кая' (repeatable; labels a-f)",
    (value: string, previous: string[] = []) => [...previous, value],
  )
  .option("--resolve-titles", "find each other wiki's title through wiki A's interlanguage links");
diffCmd.action(async (topic, opts) => {
  const wikiUrls = [
    opts.wikiA as string,
    opts.wikiB as string,
    ...(opts.wikiC ? [opts.wikiC as string] : []),
    ...(opts.wikiD ? [opts.wikiD as string] : []),
    ...(opts.wikiE ? [opts.wikiE as string] : []),
    ...(opts.wikiF ? [opts.wikiF as string] : []),
  ];

  const titles: (string | undefined)[] = [];
  for (const entry of (opts.title as string[] | undefined) ?? []) {
    const match = entry.match(/^\s*([a-f])\s*=(.+)$/i);
    const index = match ? match[1].toLowerCase().charCodeAt(0) - 97 : -1;
    if (!match || index >= wikiUrls.length || !match[2].trim()) {
      console.error(red(`Error: --title takes <label>=<title> for a wiki given with --wiki-<label>, not "${entry}"`));
      process.exit(1);
    }
    titles[index] = match[2].trim();
  }

  try {
    const result = await runDiff(topic, wikiUrls, opts.depth as string, {
      detectBorrowing: !!opts.detectBorrowing,
      titles,
      resolveTitles: !!opts.resolveTitles,
    });
    printUserFacingDiff(result);
  } catch (error) {
    console.error(red(`Error: ${error instanceof Error ? error.message : String(error)}`));
    process.exit(1);
  }
});

function printUserFacingDiff(result: DiffResult): void {
  const { wikis, comparison, outliers, pairwiseBorrowing } = result;
  const labels =
    wikis.length <= 26 ? wikis.map((_, i) => String.fromCharCode(65 + i)) : wikis.map((_, i) => `W${i + 1}`);

  console.log(heading(`Cross-Wiki Diff: "${result.pageTitle}"`));
  for (let i = 0; i < wikis.length; i++) {
    const net = wikis[i].citationNetwork;
    const hhiStr = net
      ? ` (HHI: ${net.sourceConcentrationIndex}${net.isHighConcentration ? " [concentrated]" : ""})`
      : "";
    const titleStr = wikis[i].title !== result.pageTitle ? ` "${wikis[i].title}"` : "";
    console.log(`  ${bold(`Wiki ${labels[i]}:`)} ${dim(wikis[i].url)}${titleStr}${hhiStr}`);
  }
  console.log();

  console.log(bold("── Overview ──"));
  console.log(
    `  ${"Total events".padEnd(14)} ${comparison.totalEvents.map((n) => cyan(String(n).padStart(6))).join(" ")}`,
  );
  console.log(`  ${"Sections".padEnd(14)} ${comparison.totalSections.map((n) => String(n).padStart(6)).join(" ")}`);
  console.log(`  ${"Citations".padEnd(14)} ${wikis.map((w) => String(w.summary.citations).padStart(6)).join(" ")}`);
  console.log(`  ${"Templates".padEnd(14)} ${wikis.map((w) => String(w.summary.templates).padStart(6)).join(" ")}`);
  console.log(`  ${"Reverts".padEnd(14)} ${wikis.map((w) => String(w.summary.reverts).padStart(6)).join(" ")}`);
  console.log(`  ${"Categories".padEnd(14)} ${wikis.map((w) => String(w.summary.categories).padStart(6)).join(" ")}`);
  console.log(`  ${"Wikilinks".padEnd(14)} ${wikis.map((w) => String(w.summary.wikilinks).padStart(6)).join(" ")}`);

  if (pairwiseBorrowing && pairwiseBorrowing.length > 0) {
    console.log(bold("\n── Cross-Wiki Text Propagation & Borrowing ──"));
    for (const b of pairwiseBorrowing) {
      const p = b.propagation;
      const pct = (p.jaccardSimilarity * 100).toFixed(1);
      const flag = p.isSignificantBorrowing ? red(" [SIGNIFICANT BORROWING]") : "";
      console.log(
        `  Wikis ${b.sourceWikiLabel} ↔ ${b.targetWikiLabel}: ${cyan(`${pct}%`)} Jaccard similarity (${p.sharedTokenCount} shared tokens, ${p.borrowedSpans.length} spans)${flag}`,
      );
    }
  }

  if (comparison.citedDomains.length > 0) {
    const shown = comparison.citedDomains.slice(0, 15);
    console.log(bold("\n── Cited Domains (latest revisions) ──"));
    console.log(`  ${"Domain".padEnd(28)} ${labels.map((l) => l.padStart(5)).join(" ")}`);
    for (const row of shown) {
      const values = row.counts.map((c) => (c === 0 ? dim("    0") : String(c).padStart(5)));
      console.log(`  ${row.domain.slice(0, 28).padEnd(28)} ${values.join(" ")}`);
    }
    if (comparison.citedDomains.length > shown.length) {
      console.log(dim(`  … ${comparison.citedDomains.length - shown.length} more domains`));
    }
  }

  if (comparison.eventTypeDiffs.length > 0) {
    console.log(bold("\n── Event Type Breakdown ──"));
    const headerLabels = labels.map((l) => l.padStart(5));
    console.log(`  ${"Event Type".padEnd(28)} ${headerLabels.join(" ")}`);
    console.log(`  ${"─".repeat(28)} ${"─".repeat(6 * labels.length - 1)}`);
    for (const d of comparison.eventTypeDiffs) {
      const label = d.eventType.padEnd(28);
      const values = d.counts.map((c, i) => {
        const str = String(c).padStart(5);
        const baselineZero = i === 0;
        if (!baselineZero && c !== d.counts[0]) {
          return c > d.counts[0] ? green(str) : red(str);
        }
        return str;
      });
      console.log(`  ${label} ${values.join(" ")}`);
    }
  }

  if (outliers.length > 0) {
    console.log(bold("\n── Outliers (|z-score| > 2) ──"));
    for (const o of outliers) {
      const sign = o.zScore > 0 ? "+" : "";
      console.log(
        `  Wiki ${o.wikiLabel}: ${o.eventType} = ${cyan(String(o.count))} (mean=${o.mean}, z=${sign}${o.zScore})`,
      );
    }
  }
}

// ── eval ──
const evalCmd = program
  .command("eval")
  .description("test Refract's results against benchmark pages or labeled examples")
  .option("--page <title>", "run only benchmarks for a specific page")
  .option("--ground-truth <path|builtin>", "test against labeled examples instead: a file, or builtin");
evalCmd.action(async (opts) => {
  await runEval(opts.page as string | undefined, opts.groundTruth as string | undefined);
});

// ── classify ──
program
  .command("classify")
  .addArgument(new Argument("<boundary>", "which kind of question to answer").choices(INFERENCE_BOUNDARIES))
  .description("run one classification, with its built-in rule or a model you set up")
  .option("--input <json>", 'input data as JSON string (e.g. \'{"comment": "revert vandalism"}\')')
  .option("--api-key <key>", "API key for inference provider")
  .option("--endpoint <url>", "inference provider endpoint URL (OpenAI-compatible)")
  .option("--model <name>", "model name (default: gpt-4o-mini)")
  .action(async (boundary, opts) => {
    const input = opts.input ? JSON.parse(opts.input as string) : {};
    const provider = new OpenAICompatibleProvider({
      apiKey: (opts.apiKey as string) || process.env.REFRACT_INFERENCE_API_KEY,
      endpoint: (opts.endpoint as string) || process.env.REFRACT_INFERENCE_ENDPOINT,
      model: (opts.model as string) || process.env.REFRACT_INFERENCE_MODEL,
    });
    const result = await provider.infer(boundary as InferenceBoundary, input);
    console.log(JSON.stringify(result, null, 2));
  });

// ── mcp ──
program
  .command("mcp")
  .description("start the MCP server, so an AI agent can use Refract (stdio JSON-RPC)")
  .action(async () => {
    try {
      await runMcpServer();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`Fatal MCP error: ${message}\n`);
      process.exit(1);
    }
  });

export async function cli(args: string[]): Promise<void> {
  if (args.length === 0) {
    program.outputHelp();
    return;
  }
  runArgs = args;
  try {
    await program.parseAsync(args, { from: "user" });
  } catch (err) {
    // The receipt is written as the process exits, by the handler above; this gives it the reason.
    observation?.fail(err);
    throw err;
  }
  observation?.finish(Number(process.exitCode ?? 0));
}
