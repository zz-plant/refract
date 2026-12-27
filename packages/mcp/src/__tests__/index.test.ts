import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { CLIENT_OPENING, driveStdioServer } from "../../../../tests/support/mcp-stdio.js";
import { handleToolCall, type McpServerOptions, revisionIdParam, runMcpServer } from "../index.js";

// The stdio tests send no tool call, so these handlers are never called.
const options: McpServerOptions = { analyze: vi.fn(), claim: vi.fn(), exportData: vi.fn(), cron: vi.fn() };
const run = () => runMcpServer(options);

describe("mcp stdio transport", () => {
  it("reports the package version in serverInfo", async () => {
    const replies = await driveStdioServer(run, CLIENT_OPENING);
    const init = replies.find((reply) => reply.id === 1) as {
      result?: { serverInfo?: { name?: string; version?: string } };
    };
    const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
    expect(init.result?.serverInfo).toEqual({ name: "refract-mcp", version: pkg.version });
  });

  it("answers requests and stays silent on notifications/initialized", async () => {
    const replies = await driveStdioServer(run, CLIENT_OPENING);

    expect(replies.map((r) => r.id)).toEqual([1, 2]);
    expect(replies.every((r) => r.error === undefined)).toBe(true);
  });

  it("never answers a notification, known or not, but still rejects an unknown request", async () => {
    const replies = await driveStdioServer(run, [
      { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1, reason: "client gave up" } },
      { jsonrpc: "2.0", method: "notifications/not-a-method" },
      { jsonrpc: "2.0", id: 3, method: "not/a-method" },
      { jsonrpc: "2.0", id: 4, method: "initialized" },
    ]);

    expect(replies).toEqual([
      { jsonrpc: "2.0", id: 3, error: { code: -32601, message: "Method not found: not/a-method" } },
      { jsonrpc: "2.0", id: 4, error: { code: -32601, message: "Method not found: initialized" } },
    ]);
  });
});

describe("get_statement_history", () => {
  it("passes the page and read options to the handler", async () => {
    const getStatementHistory = vi.fn().mockResolvedValue({
      revisions: [
        { revisionId: 5, timestamp: "2025-01-01T00:00:00Z", text: "A passage.", section: "", match: "exact" },
      ],
      transitions: [{ kind: "first_seen", revisionId: 5, timestamp: "2025-01-01T00:00:00Z", adjacent: false }],
      status: "present",
      historySummary: "Present.",
      latestRevisionId: 5,
      latestMatch: "exact",
      caveats: ["Coverage is the fetched revisions."],
    });
    const result = await handleToolCall(
      "get_statement_history",
      { statement: "A passage", page: "Page", api: "https://wiki.example/w/api.php", limit: 200, from: 3 },
      { ...options, getStatementHistory },
    );

    expect(getStatementHistory).toHaveBeenCalledWith("A passage", "Page", {
      api: "https://wiki.example/w/api.php",
      limit: 200,
      from: 3,
    });
    const response = JSON.parse(result.content[0].text);
    expect(response).toMatchObject({
      statement: "A passage",
      page: "Page",
      status: "present",
      latest_revision_id: 5,
      latest_match: "exact",
      caveats: ["Coverage is the fetched revisions."],
    });
    expect(response.transitions).toHaveLength(1);
    expect(response.revisions[0]).toMatchObject({ text: "A passage.", match: "exact" });
  });

  it("reports a missing callback instead of throwing", async () => {
    const result = await handleToolCall("get_statement_history", { statement: "x", page: "Pluto" }, options);

    expect(result.content[0].text).toBe("Error: no get_statement_history handler configured");
  });
});

describe("revisionIdParam", () => {
  it("accepts a number or a string of digits", () => {
    expect(revisionIdParam("analyze", { from: 71593043 }, "from")).toBe(71593043);
    expect(revisionIdParam("analyze", { from: " 71593043 " }, "from")).toBe(71593043);
  });

  it("treats a missing, null or empty value as left out", () => {
    for (const params of [{}, { from: null }, { from: "" }])
      expect(revisionIdParam("analyze", params, "from")).toBeUndefined();
  });

  it.each(["12abc", "0", "-5", "1.5", "1e9", 0, -5, 1.5, Number.NaN, true, ["7"]])("refuses %j", (from) => {
    expect(() => revisionIdParam("analyze", { from }, "from")).toThrow("analyze: from must be a revision ID");
  });

  it("points a date at since, on a tool that has it", () => {
    expect(() => revisionIdParam("analyze", { from: "2026-10-01" }, "from")).toThrow(/looks like a date.*use since/);
    expect(() => revisionIdParam("review", { from: "2026-10-01" }, "from")).toThrow(/looks like a date\.$/);
  });
});

describe("analyze", () => {
  it("passes on the range it was given, and nothing for a bound left out", async () => {
    const analyze = vi.fn().mockResolvedValue({ events: [], report: {} });
    await handleToolCall("analyze", { page: "Earth", from: "1000" }, { ...options, analyze });
    expect(analyze).toHaveBeenCalledWith("Earth", expect.objectContaining({ from: "1000", to: undefined }));
  });
});
