import type { Command } from "commander";
import { bold, cyan, dim, formatEvent, gray, heading, red, success } from "../render.js";
import { parseRevisionId } from "../revision-option.js";
import {
  exitOnFailedPages,
  extractAuth,
  sourceOrExit,
  withAnalyzerConfig,
  withGlobal,
  withRevisionSource,
} from "./options.js";
import { DOCS_URL } from "./settings.js";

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

/** `init` and `analyze`. */
export function addAnalyzeCommands(program: Command): void {
  // ── init ──
  program
    .command("init")
    .description("see a short example offline, using a made-up page")
    .option("-j, --json", "print the sample events as NDJSON")
    .action(async (opts) => {
      const { runInit } = await import("../commands/init.js");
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
    .option("-c, --cache", "cache revisions in SQLite (~/.wikihistory/refract.db); needs Node.js 22.5+ or Bun")
    .option("--pages-file <path>", "analyze each page in this file (one title per line)")
    .option("--brief-limit <n>", "max revisions in brief mode (default: 20)", parseInt)
    .option("--batch-concurrency <n>", "max pages to analyze in parallel (default: 3)", parseInt)
    .option("-r, --report", "print a JSON report on the page (ObservationReport) instead of its events")
    .option("-j, --json", "print the events as JSON, one per line, instead of opening the browser view");
  withGlobal(analyzeCmd);
  withAnalyzerConfig(analyzeCmd);
  withRevisionSource(analyzeCmd);
  analyzeCmd.action(async (page, opts) => {
    const [{ buildConfig, buildObservationReport, runAnalyze }, { attributionLines, withAttribution }] =
      await Promise.all([import("../commands/analyze.js"), import("../attribution.js")]);
    const pagesFile = opts.pagesFile as string | undefined;
    const auth = extractAuth(opts);
    const source = await sourceOrExit(opts);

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
      if (result.failed) exitOnFailedPages(result.failed);
      return;
    }

    if (!page) {
      console.error(red("Error: give a page title, or --pages-file to analyze several pages"));
      console.error(gray("  refract analyze <page> [options]"));
      process.exit(1);
    }

    const isInteractive = process.stdout.isTTY && !opts.json;
    const streamJson = !!opts.json && !opts.report;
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
      // The explorer serves revisions, so keep their text only for it.
      {
        source,
        releaseRevisionContent: !isInteractive,
        ...(streamJson
          ? {
              onEvent: (
                event: import("@refract-org/evidence-graph").EvidenceEvent,
                attribution?: import("@refract-org/evidence-graph").SourceAttribution,
              ) => {
                console.log(JSON.stringify(withAttribution(event, attribution)));
              },
            }
          : {}),
      },
    );

    const { events, revisions, coverage, attribution } = analysis;

    if (opts.report) {
      const pageId = revisions[0]?.pageId ?? 0;
      const report = buildObservationReport(page, pageId, events, revisions, attribution);
      console.log(JSON.stringify({ ...report, coverage }, null, 2));
      return;
    }

    if (opts.json) {
      if (streamJson) return;
      for (const event of events) {
        console.log(JSON.stringify(withAttribution(event, attribution)));
      }
      return;
    }

    // Interactive mode: auto-launch web UI when stdout is a TTY and no --json flag
    if (isInteractive && events.length > 0) {
      const { runExplore } = await import("../commands/explore.js");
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
}
