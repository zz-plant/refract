import type { Command } from "commander";
import { parseRevisionId } from "../revision-option.js";
import { extractAuth, withAnalyzerConfig, withGlobal } from "./options.js";

/** `visualize` and `explore`. */
export function addViewCommands(program: Command): void {
  // ── visualize ──
  const visualizeCmd = program
    .command("visualize <page>")
    .description("draw a page's changes as a Mermaid or DOT diagram")
    .option("-f, --format <format>", "output format: mermaid, dot", "mermaid")
    .option("--all", "include every event type (default: sentence changes only)");
  withGlobal(visualizeCmd);
  visualizeCmd.action(async (page, opts) => {
    const { runVisualize } = await import("../commands/visualize.js");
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
    .option("-c, --cache", "reuse cached revisions when --from and --to are both given; needs Node.js 22.5+ or Bun");
  withGlobal(exploreCmd);
  withAnalyzerConfig(exploreCmd);
  exploreCmd.action(async (page, opts) => {
    const [{ buildConfig }, { runExplore }] = await Promise.all([
      import("../commands/analyze.js"),
      import("../commands/explore.js"),
    ]);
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
}
