import type { Command } from "commander";
import { red } from "../render.js";
import { parseRevisionId } from "../revision-option.js";
import {
  batchTitles,
  exitOnFailedPages,
  extractAuth,
  sourceOrExit,
  withGlobal,
  withRevisionSource,
} from "./options.js";

/** `claim` and `field`, which follow one thing through a page's revisions. */
export function addFollowCommands(program: Command): void {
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
    .option("-c, --cache", "cache revisions in SQLite; needs Node.js 22.5+ or Bun");
  withGlobal(claimCmd);
  withRevisionSource(claimCmd);
  claimCmd.action(async (page, opts) => {
    const claimText = opts.text as string | undefined;
    if (!claimText) {
      console.error(red("Error: --text is required: give the sentence or phrase to look for"));
      process.exit(1);
    }
    const source = await sourceOrExit(opts);
    const titles = batchTitles("claim", page, opts);
    if (titles && (opts.locate || opts.sample !== undefined)) {
      console.error(
        red("Error: --sample and --locate only work with a single page, so they can't be used with --pages-file"),
      );
      process.exit(1);
    }
    const { runClaim, runClaimBatch } = await import("../commands/claim.js");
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
    const source = await sourceOrExit(opts);
    const query = { param, template: opts.template as string | undefined };
    const titles = batchTitles("field", page, opts);
    const { runField, runFieldBatch } = await import("../commands/field.js");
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
}
