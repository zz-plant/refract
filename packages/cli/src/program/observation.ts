/** Observes a run when --progress, --progress-file or --receipt asks for it. */
import type { Command } from "commander";
import type { RunObservation } from "../run-observer.js";

/** The arguments the current `cli()` call was given, for the run receipt. */
let runArgs: readonly string[] = [];

export function setRunArgs(args: readonly string[]): void {
  runArgs = args;
}

/** The run being observed, when --progress, --progress-file or --receipt asked for it. */
export let observation: RunObservation | undefined;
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

export async function startObservation(
  command: Command,
  opts: { progress?: string; progressFile?: string; receipt?: string },
): Promise<void> {
  const progressFlag = flagOrEnv(opts.progress, process.env.REFRACT_PROGRESS);
  const progressFile = flagOrEnv(opts.progressFile, process.env.REFRACT_PROGRESS_FILE);
  const receipt = flagOrEnv(opts.receipt, process.env.REFRACT_RECEIPT);
  if (!progressFlag && !progressFile && !receipt) return;
  // Loaded on demand so ordinary runs do not import the ingestion event bus.
  const { progressFormatFrom, startRunObservation } = await import("../run-observer.js");
  const progress = progressFormatFrom(progressFlag);
  observation = startRunObservation({ command: command.name(), argv: runArgs, progress, progressFile, receipt });
  installObservationHandlers();
}
