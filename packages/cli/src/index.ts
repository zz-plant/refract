import { Command } from "commander";
import { setAccountClassesEnabled } from "./account-classes.js";
import { addAnalyzeCommands } from "./program/analyze.js";
import { addDiffCommand } from "./program/diff.js";
import { addExportCommands } from "./program/export.js";
import { addFollowCommands } from "./program/follow.js";
import { observation, setRunArgs, startObservation } from "./program/observation.js";
import { addPageCommands } from "./program/pages.js";
import { addReviewCommand } from "./program/review.js";
import {
  clientCredentialsFromEnv,
  cliUserAgent,
  DOCS_URL,
  maxlagFrom,
  requestsPerMinuteFrom,
} from "./program/settings.js";
import { addToolCommands } from "./program/tools.js";
import { addViewCommands } from "./program/view.js";
import { addWatchCommands } from "./program/watch.js";
import { REFRACT_VERSION } from "./version.js";

export { extractAuth } from "./program/options.js";
export {
  CLI_MAXLAG_SECONDS,
  clientCredentialsFromEnv,
  cliUserAgent,
  maxlagFrom,
  requestsPerMinuteFrom,
} from "./program/settings.js";

export const program = new Command();

program
  .name("refract")
  .description("git log for public knowledge: typed events for changes across revision histories")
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
  .option(
    "--no-account-classes",
    "skip the list=users lookup that adds account classes and ages to events (or REFRACT_ACCOUNT_CLASSES=off)",
  )
  .hook("preAction", async (_program, command) => {
    const opts = command.optsWithGlobals() as {
      userAgent?: string;
      requestsPerMinute?: string;
      maxlag?: string;
      progress?: string;
      progressFile?: string;
      receipt?: string;
      accountClasses?: boolean;
    };
    // Loaded here rather than at module load so --version and --help do not pay
    // for the ingestion package and its analyzers.
    const { setDefaultClientCredentials, setDefaultMaxlag, setDefaultUserAgent, setWikimediaRequestsPerMinute } =
      await import("@refract-org/ingestion");
    setDefaultUserAgent(cliUserAgent(opts.userAgent ?? process.env.REFRACT_USER_AGENT));
    setDefaultClientCredentials(clientCredentialsFromEnv());
    setWikimediaRequestsPerMinute(
      requestsPerMinuteFrom(opts.requestsPerMinute ?? process.env.REFRACT_REQUESTS_PER_MINUTE),
    );
    setDefaultMaxlag(maxlagFrom(opts.maxlag ?? process.env.REFRACT_MAXLAG));
    setAccountClassesEnabled(opts.accountClasses !== false);
    await startObservation(command, opts);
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

// `refract --help` lists the commands in this order.
addAnalyzeCommands(program);
addReviewCommand(program);
addFollowCommands(program);
addPageCommands(program);
addExportCommands(program);
addWatchCommands(program);
addViewCommands(program);
addDiffCommand(program);
addToolCommands(program);

export async function cli(args: string[]): Promise<void> {
  if (args.length === 0) {
    program.outputHelp();
    return;
  }
  setRunArgs(args);
  try {
    await program.parseAsync(args, { from: "user" });
  } catch (err) {
    // The receipt is written as the process exits, by the handler above; this gives it the reason.
    observation?.fail(err);
    throw err;
  }
  observation?.finish(Number(process.exitCode ?? 0));
}
