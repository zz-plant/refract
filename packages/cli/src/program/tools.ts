import type { InferenceBoundary } from "@refract-org/evidence-graph";
import { Argument, type Command } from "commander";
import { INFERENCE_BOUNDARIES } from "../inference-boundaries.js";

/** `eval`, `classify` and `mcp`. */
export function addToolCommands(program: Command): void {
  // ── eval ──
  const evalCmd = program
    .command("eval")
    .description("test Refract's results against benchmark pages or labeled examples")
    .option("--page <title>", "run only benchmarks for a specific page")
    .option("--ground-truth <path|builtin>", "test against labeled examples instead: a file, or builtin");
  evalCmd.action(async (opts) => {
    const { runEval } = await import("../commands/eval.js");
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
      const { OpenAICompatibleProvider } = await import("../inference-provider.js");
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
    .description(
      "start the MCP server, so an AI agent can use Refract (stdio JSON-RPC, or Streamable HTTP with --http)",
    )
    .option("--http <port>", "serve Streamable HTTP on this port instead of stdio")
    .option("--host <host>", "host to bind for --http (default 127.0.0.1)")
    .action(async (opts) => {
      try {
        if (opts.http !== undefined) {
          const port = Number(opts.http);
          if (!Number.isInteger(port) || port < 0 || port > 65535) {
            throw new Error(`--http needs a port between 0 and 65535 (got ${opts.http})`);
          }
          const { runMcpHttpServer } = await import("../commands/mcp-http.js");
          await runMcpHttpServer({ port, host: opts.host as string | undefined });
        } else {
          const { runMcpServer } = await import("../commands/mcp.js");
          await runMcpServer();
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        process.stderr.write(`Fatal MCP error: ${message}\n`);
        process.exit(1);
      }
    });
}
