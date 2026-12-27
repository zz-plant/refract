import { readFileSync } from "node:fs";
import type { Command } from "commander";
import { parseRevisionId } from "../revision-option.js";
import { extractAuth, withGlobal } from "./options.js";

/** `review`. */
export function addReviewCommand(program: Command): void {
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
    const { acknowledgeReview, filterReviewEntries, observeReview, renderReview } = await import(
      "../commands/review.js"
    );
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
}
