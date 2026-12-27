import type { Command } from "commander";
import { observation } from "./observation.js";
import { extractAuth, withGlobal } from "./options.js";

/** `watch`, `stream` and `cron`, which look for new edits. */
export function addWatchCommands(program: Command): void {
  // ── watch ──
  const watchCmd = program
    .command("watch <page>")
    .description("keep checking a page and print new edits as they come in")
    .option("-s, --section <name>", "watch a specific section only")
    .option("-i, --interval <ms>", "how often to check, in ms (default: 60000)", parseInt);
  withGlobal(watchCmd);
  watchCmd.action(async (page, opts) => {
    const { runWatch } = await import("../commands/watch.js");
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
    const { runStream } = await import("../commands/stream.js");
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
    const { runCron } = await import("../commands/cron.js");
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
}
