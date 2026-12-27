import type { Command } from "commander";
import type { DiffResult } from "../commands/diff.js";
import { bold, cyan, dim, green, heading, red } from "../render.js";

/** `diff`. */
export function addDiffCommand(program: Command): void {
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
      const { runDiff } = await import("../commands/diff.js");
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
}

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
