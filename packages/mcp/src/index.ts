import { readFileSync } from "node:fs";
import {
  type AnalyzerConfig,
  DEFAULT_ANALYZER_CONFIG,
  type EvidenceEvent,
  SCHEMA_FILES,
} from "@refract-org/evidence-graph";

const CLIENT_NAME = "refract-mcp";

/** Read this package's version from its manifest in source and built layouts. */
function packageVersion(): string {
  for (const relative of ["../package.json", "../../package.json"]) {
    try {
      const manifest = JSON.parse(readFileSync(new URL(relative, import.meta.url), "utf8")) as { version?: unknown };
      if (typeof manifest.version === "string") return manifest.version;
    } catch {
      // Try the next layout.
    }
  }
  return "0.0.0";
}

const CLIENT_VERSION = packageVersion();
export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;
export const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];

export function negotiateProtocolVersion(requested: unknown): string {
  return typeof requested === "string" && (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
    ? requested
    : LATEST_PROTOCOL_VERSION;
}

const SCHEMA_DESCRIPTIONS: Record<string, string> = {
  "evidence-event": "JSON Schema for one EvidenceEvent (the NDJSON event envelope).",
  "evidence-bundle": "JSON Schema for refract-evidence-bundle/v1 (`refract export --bundle`).",
  "verification-bundle": "JSON Schema for refract-verification-bundle/v1 (`refract export --proof`).",
  "replay-manifest": "JSON Schema for refract-replay-manifest/v1 (`refract export --manifest`).",
  "run-receipt": "JSON Schema for refract-run-receipt/v1 (`--receipt`).",
  "review-report": "JSON Schema for refract-review/v1 (saved review reports).",
};

/** The published JSON Schema files, offered as MCP resources. */
export const MCP_RESOURCES = Object.keys(SCHEMA_FILES).map((name) => ({
  uri: `refract://schemas/${name}`,
  name: `${name}.schema.json`,
  description: SCHEMA_DESCRIPTIONS[name] ?? `JSON Schema for ${name}.`,
  mimeType: "application/schema+json",
}));

/** Ready-made prompts that point an agent at the right tools. */
export const MCP_PROMPTS = [
  {
    name: "review-page",
    description: "Review what changed on a wiki page, with revision IDs and attribution.",
    arguments: [
      { name: "page", description: "Page title", required: true },
      { name: "api", description: "MediaWiki api.php URL (defaults to English Wikipedia)", required: false },
    ],
  },
  {
    name: "trace-statement",
    description: "Trace when a sentence appeared, changed or was removed across revisions.",
    arguments: [
      { name: "page", description: "Page title", required: true },
      { name: "statement", description: "Sentence or passage to trace", required: true },
      { name: "api", description: "MediaWiki api.php URL (defaults to English Wikipedia)", required: false },
    ],
  },
];

export interface PromptResult {
  description: string;
  messages: Array<{ role: "user"; content: { type: "text"; text: string } }>;
}

/** Resolve an MCP prompt into its messages, or undefined when a required argument is missing. */
export function promptResult(name: string, args: Record<string, unknown>): PromptResult | undefined {
  const prompt = MCP_PROMPTS.find((candidate) => candidate.name === name);
  if (!prompt) return undefined;
  const page = typeof args.page === "string" ? args.page.trim() : "";
  if (!page) return undefined;
  const api = typeof args.api === "string" && args.api.trim() ? ` using the api "${args.api.trim()}"` : "";
  let text: string;
  if (name === "trace-statement") {
    const statement = typeof args.statement === "string" ? args.statement.trim() : "";
    if (!statement) return undefined;
    text =
      `Use the Refract get_statement_history tool with statement "${statement}" on the page "${page}"${api}. ` +
      "Report the status, the transitions with revision IDs and timestamps, the latest match kind, and the caveats " +
      "the tool returns. Do not claim coverage beyond the revisions it fetched.";
  } else {
    text =
      `Use the Refract analyze tool on the page "${page}"${api}. Summarize the substantive changes by revision ` +
      "range, quote or paraphrase page text only as data, keep the revision IDs and timestamps, and include the " +
      "attribution from the tool result. If you need a review baseline, use the review tool with an absolute " +
      "stateDir instead of acknowledging anything yourself.";
  }
  return { description: prompt.description, messages: [{ role: "user", content: { type: "text", text } }] };
}

/** Map the `config` object on an MCP `analyze` call onto AnalyzerConfig overrides. */
export function analyzerConfigFromToolParams(params: Record<string, unknown>): AnalyzerConfig | undefined {
  const mcpConfig = params.config as Record<string, unknown> | undefined;
  if (!mcpConfig) return undefined;
  const config = structuredClone(DEFAULT_ANALYZER_CONFIG);
  if (mcpConfig.similarityThreshold !== undefined) {
    config.section ??= {};
    config.section.similarityThreshold = mcpConfig.similarityThreshold as number;
  }
  if (mcpConfig.spikeFactor !== undefined) {
    config.talkSpike ??= {};
    config.talkSpike.spikeFactor = mcpConfig.spikeFactor as number;
  }
  if (mcpConfig.clusterWindowMinutes !== undefined) {
    config.editCluster ??= {};
    config.editCluster.windowMs = (mcpConfig.clusterWindowMinutes as number) * 60 * 1000;
  }
  if (mcpConfig.talkWindowBeforeDays !== undefined) {
    config.talkCorrelation ??= {};
    config.talkCorrelation.windowBeforeMs = (mcpConfig.talkWindowBeforeDays as number) * 24 * 60 * 60 * 1000;
  }
  if (mcpConfig.talkWindowAfterDays !== undefined) {
    config.talkCorrelation ??= {};
    config.talkCorrelation.windowAfterMs = (mcpConfig.talkWindowAfterDays as number) * 24 * 60 * 60 * 1000;
  }
  if (mcpConfig.renameDetection !== undefined) {
    const mode = mcpConfig.renameDetection as string;
    if (mode === "exact" || mode === "similarity" || mode === "none") {
      config.section ??= {};
      config.section.renameDetection = mode;
    }
  }
  return config;
}

let _clientCapabilities: Record<string, unknown> | null = null;
const pendingSampling = new Map<string, { resolve: (value: unknown) => void; reject: (err: Error) => void }>();

export const TOOLS = [
  {
    name: "analyze",
    description:
      "Analyze a MediaWiki page's full edit history. Returns a structured event stream: claims, citations, sections, templates, categories, wikilinks, and reverts — all provenance-tagged with revision IDs and timestamps.",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "string", description: "Page title (e.g. 'Bitcoin', 'Climate change')" },
        depth: {
          type: "string",
          enum: ["brief", "detailed", "forensic"],
          description:
            "Analysis depth: brief (event metadata only), detailed (text included), forensic (full wikitext)",
        },
        api: { type: "string", description: "MediaWiki API base URL. Defaults to English Wikipedia." },
        from: { type: "string", description: "Start revision ID" },
        to: { type: "string", description: "End revision ID" },
        since: { type: "string", description: "Re-observe from ISO timestamp" },
        config: {
          type: "object",
          description: "Analyzer configuration overrides",
          properties: {
            similarityThreshold: { type: "number", description: "Sentence matching threshold (0-1)" },
            spikeFactor: { type: "number", description: "Talk activity spike multiplier" },
            clusterWindowMinutes: { type: "number", description: "Edit cluster window in minutes" },
            talkWindowBeforeDays: { type: "number", description: "Talk correlation window before (days)" },
            talkWindowAfterDays: { type: "number", description: "Talk correlation window after (days)" },
            renameDetection: { type: "string", description: "Section rename: exact, similarity, none" },
          },
        },
      },
      required: ["page"],
    },
  },
  {
    name: "claim",
    description:
      "Track a specific sentence's provenance across revisions. Shows when a sentence first appeared, was removed, or was reintroduced — with section context and revision IDs.",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "string", description: "Page title" },
        text: { type: "string", description: "Sentence text to track (partial match supported)" },
        api: { type: "string", description: "MediaWiki API base URL" },
      },
      required: ["page", "text"],
    },
  },
  {
    name: "export",
    description:
      "Export page analysis as structured JSON. Returns all events with revision, section, and timestamp provenance.",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "string", description: "Page title" },
        depth: { type: "string", enum: ["brief", "detailed", "forensic"], description: "Analysis depth" },
        api: { type: "string", description: "MediaWiki API base URL" },
        since: { type: "string", description: "Re-observe from ISO timestamp" },
      },
      required: ["page"],
    },
  },
  {
    name: "cron",
    description: "One-shot re-observation for cron: reads a pages file, runs analysis, reports new events.",
    inputSchema: {
      type: "object",
      properties: {
        pagesFile: { type: "string", description: "Path to file with page titles (one per line)" },
      },
      required: ["pagesFile"],
    },
  },
  {
    name: "classify",
    description:
      "Ask a model to classify a single observation boundary — revert detection, sentence similarity, edit type, template signal, or activity spike. Uses MCP sampling if no API key is configured, otherwise calls the configured provider.",
    inputSchema: {
      type: "object",
      properties: {
        boundary: {
          type: "string",
          enum: ["revert", "sentence_similarity", "heuristic", "template_signal", "activity_spike"],
          description: "Which inference boundary to classify",
        },
        input: {
          type: "object",
          description: "Input data for the boundary (field names vary by boundary type)",
        },
        apiKey: {
          type: "string",
          description: "API key for the inference provider (optional; falls back to MCP sampling)",
        },
        endpoint: { type: "string", description: "Inference provider endpoint URL (default: OpenAI-compatible)" },
        model: { type: "string", description: "Model name (default: gpt-4o-mini)" },
      },
      required: ["boundary", "input"],
    },
  },
  {
    name: "get_statement_history",
    description:
      "Track a statement's trajectory across a page's revisions. A revision matches when its text contains the statement after lowercasing and collapsing whitespace, or else, partially, when one sentence holds at least 70% of the statement's words longer than three characters (at least three such words); a partial match does not establish the same meaning. Returns each transition (first seen, wording changed, removed, reintroduced) with the fetched revisions it lies between, revert evidence, how many revisions the result held, and the nearest remaining sentence on a removal; plus matched revisions, an overall status, and a short change summary.",
    inputSchema: {
      type: "object",
      properties: {
        statement: { type: "string", description: "Raw text statement to track" },
        page: { type: "string", description: "MediaWiki page title to ground against" },
        context: { type: "string", description: "Optional use-context slug for scoped analysis" },
        depth: {
          type: "string",
          enum: ["brief", "detailed", "forensic"],
          description: "History depth: brief, detailed, or forensic",
        },
        api: { type: "string", description: "MediaWiki API base URL. Defaults to English Wikipedia." },
        limit: {
          type: "number",
          description: "Revisions to read (default 50, or the whole range when both from and to are given)",
        },
        from: { type: "number", description: "Read forward from this revision ID" },
        to: { type: "number", description: "Read back from this revision ID" },
      },
      required: ["statement", "page"],
    },
  },
  {
    name: "snapshot",
    description:
      "Return the revision of a MediaWiki page that was live at a date: the newest revision at or before the end of that date, stepping back past a state a later edit reverted within 48 hours, with its revision ID, timestamp, section headings, and text.",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "string", description: "Page title" },
        at: {
          type: "string",
          description:
            "Target date, read to its end in UTC, or timestamp, ISO 8601 (e.g. '2024-01-15'). Defaults to the current time.",
        },
        api: { type: "string", description: "MediaWiki API base URL. Defaults to English Wikipedia." },
        revisionLimit: {
          type: "number",
          description: "Revisions read on each side of the date to find reverted states (default 10)",
        },
        content: {
          type: "string",
          enum: ["plain", "wikitext", "none"],
          description: "Page text to include: plain (markup stripped, default), wikitext, or none",
        },
      },
      required: ["page"],
    },
  },
  {
    name: "review",
    description:
      "Observe changes to a list of pages since their last acknowledged review and return the saved review report as JSON. Saves revisions and the report under stateDir. Never acknowledges: a person inspects the report and acknowledges it with the CLI command the result gives, and an incomplete report cannot be acknowledged.",
    inputSchema: {
      type: "object",
      properties: {
        pages: { type: "array", items: { type: "string" }, description: "Page titles to review" },
        stateDir: {
          type: "string",
          description:
            "Absolute path of the review state directory. All state and saved reports are written here; use the same directory the person acknowledges with.",
        },
        api: { type: "string", description: "MediaWiki API base URL. Defaults to English Wikipedia." },
        from: {
          type: "number",
          description: "Initial comparison baseline revision ID for a page with no acknowledged review",
        },
        limit: { type: "number", description: "New revisions per page per call (default 200); call again to resume" },
        sample: {
          type: "boolean",
          description: "Review the bundled fictional history offline instead of pages",
        },
        eventTypes: {
          type: "array",
          items: { type: "string" },
          description: "Show only these event types in view; the saved report stays unfiltered",
        },
        section: { type: "string", description: "Show only events in this section in view" },
        text: { type: "string", description: "Show only events whose text contains this in view" },
      },
      required: ["stateDir"],
    },
  },
];

function send(response: McpJsonRpcResponse): void {
  process.stdout.write(`${JSON.stringify(response)}\n`);
}

function summarizeEvents(events: EvidenceEvent[]): { byType: Record<string, number>; sections: number } {
  const byType: Record<string, number> = {};
  const secSet = new Set<string>();
  for (const e of events) {
    byType[e.eventType] = (byType[e.eventType] ?? 0) + 1;
    if (e.section) secSet.add(e.section);
  }
  return { byType, sections: secSet.size };
}

function formatEventLine(e: EvidenceEvent): string {
  const section = e.section ? ` [${e.section}]` : "";
  const facts = e.deterministicFacts.map((f) => f.fact).join("; ");
  const detail = facts ? ` — ${facts}` : "";
  return `[${e.timestamp}] ${e.eventType} (rev ${e.fromRevisionId}→${e.toRevisionId})${section}${detail}`;
}

function formatAnalyzeSummary(events: EvidenceEvent[], report: unknown): string {
  const summary = summarizeEvents(events);
  const lines: string[] = [];
  lines.push(`Analysis total events: ${events.length}`);
  lines.push(`Sections with activity: ${summary.sections}`);
  for (const [type, count] of Object.entries(summary.byType).sort(([, a], [, b]) => b - a)) {
    lines.push(`  ${type}: ${count}`);
  }
  if (events.length > 0) {
    const sample = events.slice(0, 30);
    lines.push("");
    lines.push("Sample events:");
    for (const e of sample) lines.push(`  ${formatEventLine(e)}`);
    if (events.length > 30) lines.push(`  ... and ${events.length - 30} more events`);
  }
  if (typeof report === "object" && report !== null) {
    const r = report as Record<string, unknown>;
    for (const [key, value] of Object.entries(r)) {
      lines.push(`  ${key}: ${String(value)}`);
    }
  }
  return lines.join("\n");
}

/**
 * The revision ID in `params[key]`, as a number, or undefined when the call leaves it out. Accepts a
 * number or a string of digits. Anything else throws, so that a date such as "2026-10-01" isn't read
 * as revision 2026.
 */
export function revisionIdParam(tool: string, params: Record<string, unknown>, key: string): number | undefined {
  const value = params[key];
  if (value === undefined || value === null || value === "") return undefined;
  const id = typeof value === "string" && /^[1-9]\d*$/.test(value.trim()) ? Number(value) : value;
  if (typeof id === "number" && Number.isSafeInteger(id) && id >= 1) return id;
  const takesSince = TOOLS.some(({ name, inputSchema }) => name === tool && "since" in inputSchema.properties);
  const hint =
    typeof value === "string" && /^\d{4}-\d{2}/.test(value.trim())
      ? ` This looks like a date.${takesSince ? " To start from a date, use since." : ""}`
      : "";
  throw new Error(`${tool}: ${key} must be a revision ID, such as 71593043.${hint}`);
}

/** The read options `get_statement_history` passes on: which wiki, and which revisions. */
export interface StatementHistoryOptions {
  api?: string;
  limit?: number;
  from?: number;
  to?: number;
}

/** The `get_statement_history` read options in `params`, checked. A bound or limit must be a positive integer. */
export function statementHistoryOptions(params: Record<string, unknown>): StatementHistoryOptions {
  const options: StatementHistoryOptions = {};
  if (typeof params.api === "string") options.api = params.api;
  for (const key of ["limit", "from", "to"] as const) {
    const value = params[key];
    if (value === undefined) continue;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
      throw new Error(`get_statement_history: ${key} must be a positive integer.`);
    options[key] = value;
  }
  return options;
}

type Row = Record<string, unknown>;
const pick = (row: Row, keys: readonly string[]): Row =>
  Object.fromEntries(keys.filter((key) => row[key] !== undefined).map((key) => [key, row[key]]));

const BRIEF_REVISION = ["revisionId", "timestamp"] as const;
const DETAILED_REVISION = ["revisionId", "timestamp", "section", "text", "match"] as const;
const BRIEF_TRANSITION = [
  "kind",
  "revisionId",
  "timestamp",
  "previousRevisionId",
  "adjacent",
  "heldRevisions",
  "endedByRevisionId",
  "endedAt",
] as const;

/**
 * The `get_statement_history` response for a claim history: matched revisions
 * and transitions cut to `depth` (`brief` keeps IDs, times and how long each
 * state held; `detailed` adds text; `forensic` keeps everything), with the
 * status, summary, latest match and caveats.
 */
export function statementHistoryResponse(params: Record<string, unknown>, history: unknown): Row {
  const h = (history ?? {}) as Row;
  const depth = (params.depth as string) ?? "detailed";
  const rows = (value: unknown) => (Array.isArray(value) ? (value as Row[]) : []);
  const revisions = rows(h.revisions).map((r) =>
    depth === "forensic" ? r : pick(r, depth === "brief" ? BRIEF_REVISION : DETAILED_REVISION),
  );
  const transitions = rows(h.transitions).map((t) => (depth === "brief" ? pick(t, BRIEF_TRANSITION) : t));
  return {
    statement: params.statement,
    page: params.page,
    context: params.context,
    revisions,
    transitions,
    status: h.status,
    history_summary: h.historySummary,
    latest_revision_id: h.latestRevisionId,
    latest_match: h.latestMatch,
    caveats: h.caveats,
    ...(h.attribution ? { attribution: h.attribution } : {}),
  };
}

export interface McpServerOptions {
  analyze: (
    page: string,
    options?: {
      depth?: string;
      api?: string;
      from?: string;
      to?: string;
      since?: string;
      config?: AnalyzerConfig | undefined;
    },
  ) => Promise<{ events: EvidenceEvent[]; report: unknown }>;
  claim: (page: string, text: string, options?: { api?: string }) => Promise<unknown>;
  exportData: (page: string, options?: { depth?: string; api?: string; since?: string }) => Promise<unknown>;
  cron: (pagesFile: string) => Promise<unknown>;
  classify?: (boundary: string, input: unknown) => Promise<unknown>;
  /** Receives the statement, the page it is tracked on, and the read options the tool was given. */
  getStatementHistory?: (statement: string, page: string, options?: StatementHistoryOptions) => Promise<unknown>;
  /** Receives the `snapshot` tool's arguments; the result is returned as JSON. */
  snapshot?: (args: Record<string, unknown>) => Promise<unknown>;
  /** Receives the `review` tool's arguments; the result is returned as JSON. */
  review?: (args: Record<string, unknown>) => Promise<unknown>;
}

export async function handleToolCall(
  name: string,
  args: Record<string, unknown> | undefined,
  options: McpServerOptions,
): Promise<{ content: { type: string; text: string }[] }> {
  const params = args ?? {};
  const apiUrl = params.api as string | undefined;

  switch (name) {
    case "analyze": {
      const page = params.page as string;
      const depth = (params.depth as string) ?? "detailed";
      const from = revisionIdParam(name, params, "from");
      const to = revisionIdParam(name, params, "to");
      const since = params.since as string | undefined;

      const config = analyzerConfigFromToolParams(params);

      const { events, report } = await options.analyze(page, {
        depth,
        api: apiUrl,
        from: from?.toString(),
        to: to?.toString(),
        since,
        config,
      });
      const text = formatAnalyzeSummary(events, report);
      return { content: [{ type: "text", text }] };
    }

    case "claim": {
      const page = params.page as string;
      const text = params.text as string;
      const result = await options.claim(page, text, { api: apiUrl });
      const textResult = typeof result === "string" ? result : String(result);
      if (!textResult.trim()) {
        return { content: [{ type: "text", text: `Sentence "${text}" not found in "${page}" revision history.` }] };
      }
      return { content: [{ type: "text", text: textResult.trim() }] };
    }

    case "export": {
      const page = params.page as string;
      const depth = (params.depth as string) ?? "detailed";
      const since = params.since as string | undefined;
      const result = await options.exportData(page, { depth, api: apiUrl, since });
      const textResult = typeof result === "string" ? result : String(result);
      return { content: [{ type: "text", text: textResult }] };
    }

    case "cron": {
      const pagesFile = params.pagesFile as string;
      const fs = await import("node:fs");
      if (!fs.existsSync(pagesFile)) {
        return { content: [{ type: "text", text: `Error: pages file not found: ${pagesFile}` }] };
      }
      const pages = fs
        .readFileSync(pagesFile, "utf-8")
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      const results: Array<{ page: string; newEvents: number; ok: boolean; error?: string }> = [];
      for (const page of pages) {
        try {
          const { events } = await options.analyze(page, { depth: "brief", api: apiUrl });
          results.push({ page, newEvents: events.length, ok: true });
        } catch (err) {
          results.push({ page, newEvents: 0, ok: false, error: String(err) });
        }
      }
      const totalNew = results.reduce((s, r) => s + r.newEvents, 0);
      const errors = results.filter((r) => !r.ok).length;
      const lines = [
        "Cron re-observation:",
        `  Pages checked: ${results.length}`,
        `  New events total: ${totalNew}`,
        `  Errors: ${errors}`,
      ];
      const changed = results.filter((r) => r.newEvents > 0);
      if (changed.length > 0) {
        lines.push("", "Changed pages:");
        for (const r of changed) lines.push(`  ${r.page}: ${r.newEvents} new events`);
      }
      const failed = results.filter((r) => !r.ok);
      if (failed.length > 0) {
        lines.push("", "Errors:");
        for (const f of failed) lines.push(`  ${f.page}: ${f.error ?? "unknown error"}`);
      }
      return { content: [{ type: "text", text: lines.join("\n") }] };
    }

    case "classify": {
      if (!options.classify) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  boundary: (params.boundary as string) || "",
                  output: {},
                  source: "default",
                  note: "No inference provider configured. Set REFRACT_INFERENCE_API_KEY or connect via MCP client with sampling support.",
                },
                null,
                2,
              ),
            },
          ],
        };
      }
      const boundary = params.boundary as string;
      const input = params.input as Record<string, unknown>;
      if (!boundary || !input) {
        return { content: [{ type: "text", text: "Error: missing 'boundary' or 'input' parameters" }] };
      }

      try {
        const result = await options.classify(boundary, input);
        const textResult = typeof result === "string" ? result : String(result);
        return { content: [{ type: "text", text: textResult }] };
      } catch (error) {
        return { content: [{ type: "text", text: `Error: ${String(error)}` }] };
      }
    }

    case "get_statement_history": {
      if (!options.getStatementHistory)
        return { content: [{ type: "text", text: "Error: no get_statement_history handler configured" }] };
      const history = await options.getStatementHistory(
        params.statement as string,
        params.page as string,
        statementHistoryOptions(params),
      );
      return { content: [{ type: "text", text: JSON.stringify(statementHistoryResponse(params, history), null, 2) }] };
    }

    case "snapshot":
    case "review": {
      const handler = name === "snapshot" ? options.snapshot : options.review;
      if (!handler) return { content: [{ type: "text", text: `Error: no ${name} handler configured` }] };
      return { content: [{ type: "text", text: JSON.stringify(await handler(params), null, 2) }] };
    }

    default:
      return { content: [{ type: "text", text: `Unknown tool: ${name}` }] };
  }
}

export interface McpJsonRpcRequest {
  jsonrpc: string;
  id?: number | string;
  method: string;
  params?: Record<string, unknown>;
}

export interface McpJsonRpcResponse {
  jsonrpc: "2.0";
  id: number | string;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface McpProtocolOptions {
  /** Advertise sampling; stdio servers support it, HTTP servers do not. */
  sampling: boolean;
  serverInfo: { name: string; version: string };
  callTool: (
    name: string,
    args: Record<string, unknown> | undefined,
    meta?: { progressToken?: unknown },
  ) => Promise<unknown>;
  onInitialize?: (capabilities: Record<string, unknown> | null) => void;
  onToolError?: (message: string) => void;
}

/**
 * Handle one JSON-RPC request shared by the stdio and HTTP MCP servers. Returns
 * the response to send, or null for a notification (no id).
 */
export async function handleMcpProtocolRequest(
  request: McpJsonRpcRequest,
  options: McpProtocolOptions,
): Promise<McpJsonRpcResponse | null> {
  if (request.id === undefined) return null;
  const id = request.id;
  const error = (code: number, message: string): McpJsonRpcResponse => ({
    jsonrpc: "2.0",
    id,
    error: { code, message },
  });

  switch (request.method) {
    case "initialize": {
      const capabilities = (request.params?.capabilities as Record<string, unknown> | undefined) ?? null;
      options.onInitialize?.(capabilities);
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: negotiateProtocolVersion(request.params?.protocolVersion),
          capabilities: {
            tools: {},
            resources: {},
            prompts: {},
            ...(options.sampling ? { sampling: {} } : {}),
          },
          serverInfo: options.serverInfo,
        },
      };
    }

    case "ping":
      return { jsonrpc: "2.0", id, result: {} };

    case "tools/list":
      return { jsonrpc: "2.0", id, result: { tools: TOOLS } };

    case "tools/call": {
      const toolParams = request.params as
        | { name?: string; arguments?: Record<string, unknown>; _meta?: { progressToken?: unknown } }
        | undefined;
      if (!toolParams?.name) return error(-32602, "Missing tool name");
      try {
        const result = await options.callTool(toolParams.name, toolParams.arguments, toolParams._meta);
        return { jsonrpc: "2.0", id, result };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        options.onToolError?.(message);
        return {
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: `Error: ${message}` }], isError: true },
        };
      }
    }

    case "resources/list":
      return { jsonrpc: "2.0", id, result: { resources: MCP_RESOURCES } };

    case "resources/read": {
      const uri = request.params?.uri;
      const name =
        typeof uri === "string" && uri.startsWith("refract://schemas/") ? uri.slice("refract://schemas/".length) : "";
      const text = Object.hasOwn(SCHEMA_FILES, name) ? SCHEMA_FILES[name] : undefined;
      if (!text) return error(-32002, `Resource not found: ${String(uri)}`);
      return { jsonrpc: "2.0", id, result: { contents: [{ uri, mimeType: "application/schema+json", text }] } };
    }

    case "prompts/list":
      return { jsonrpc: "2.0", id, result: { prompts: MCP_PROMPTS } };

    case "prompts/get": {
      const name = request.params?.name;
      const args = (request.params?.arguments as Record<string, unknown> | undefined) ?? {};
      if (typeof name !== "string" || !MCP_PROMPTS.some((candidate) => candidate.name === name)) {
        return error(-32602, `Unknown prompt: ${String(name)}`);
      }
      const result = promptResult(name, args);
      if (!result) return error(-32602, `Prompt ${name} is missing required arguments`);
      return { jsonrpc: "2.0", id, result };
    }

    default:
      return error(-32601, `Method not found: ${request.method}`);
  }
}

/** Handle a JSON-RPC request using the provided McpServerOptions. */
async function handleRequest(request: McpJsonRpcRequest, options: McpServerOptions): Promise<void> {
  const response = await handleMcpProtocolRequest(request, {
    sampling: true,
    serverInfo: { name: CLIENT_NAME, version: CLIENT_VERSION },
    callTool: (name, args) => handleToolCall(name, args, options),
    onInitialize: (capabilities) => {
      _clientCapabilities = capabilities;
      process.stderr.write("Refract MCP server initialized.\n");
    },
    onToolError: (message) => process.stderr.write(`Tool error: ${message}\n`),
  });
  if (response) send(response);
}

/** Start the MCP JSON-RPC server over stdio for AI agent integration. */
export async function runMcpServer(options: McpServerOptions): Promise<void> {
  process.stderr.write("Refract MCP server starting...\n");

  let buffer = "";

  process.stdin.setEncoding("utf-8");

  for await (const chunk of process.stdin) {
    buffer += chunk;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      if (!line.trim()) continue;

      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }

      const id = String(msg.id ?? "");
      if (pendingSampling.has(id)) {
        const handler = pendingSampling.get(id);
        if (!handler) continue;
        pendingSampling.delete(id);
        if (msg.error) {
          handler.reject(new Error(String((msg.error as Record<string, unknown>).message ?? "Sampling error")));
        } else {
          handler.resolve({ jsonrpc: "2.0", id, result: msg.result });
        }
        continue;
      }

      const request = msg as unknown as {
        jsonrpc: string;
        id: number | string;
        method: string;
        params?: Record<string, unknown>;
      };
      if (request.jsonrpc !== "2.0") continue;

      // No id makes this a notification, and JSON-RPC 2.0 forbids replying to
      // one, even to say the method is unknown. MCP clients send
      // notifications/initialized after the handshake and
      // notifications/cancelled when they abandon a request; neither needs
      // action here, and any other notification is dropped the same way.
      if (!("id" in msg)) continue;

      handleRequest(request, options).catch((err) => {
        process.stderr.write(`Unhandled error: ${err.message}\n`);
      });
    }
  }
}

/** Create a new MCP server instance with the given options. */
export const createMcpServer = runMcpServer;
