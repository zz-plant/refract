import type { Command } from "commander";
import { DelegationInputError, WHEN_RULES } from "../commands/delegation-options.js";
import { red } from "../render.js";
import { parseRevisionId } from "../revision-option.js";
import {
  batchTitles,
  exitOnFailedPages,
  extractAuth,
  sourceOrExit,
  withAnalyzerConfig,
  withGlobal,
  withRevisionSource,
} from "./options.js";

/** `export`, `verify` and `delegation`, which write or check files for other systems. */
export function addExportCommands(program: Command): void {
  // ── export ──
  const exportCmd = program
    .command("export [page]")
    .description("print a page's changes as JSON, CSV, HTML, Parquet or SQLite")
    .option("-f, --format <format>", "output format: json, csv, ndjson, html, parquet, sqlite", "json")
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
    const [{ buildConfig }, { runBatchExport, runExport }] = await Promise.all([
      import("../commands/analyze.js"),
      import("../commands/export.js"),
    ]);
    const config = buildConfig(opts);
    const source = await sourceOrExit(opts);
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
    const { runVerify } = await import("../commands/verify.js");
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
      const [{ buildConfig }, { runDelegation }] = await Promise.all([
        import("../commands/analyze.js"),
        import("../commands/delegation.js"),
      ]);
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
}
