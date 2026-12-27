import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { LATEST_PROTOCOL_VERSION } from "../commands/mcp.js";
import { createMcpHttpServer } from "../commands/mcp-http.js";

const servers: Server[] = [];

async function start(token?: string): Promise<string> {
  const server = createMcpHttpServer({ port: 0, token, log: () => {} });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

interface RpcResult {
  protocolVersion?: string;
  capabilities?: Record<string, unknown>;
  tools?: Array<{ name: string }>;
  resources?: Array<{ uri: string }>;
  prompts?: Array<{ name: string }>;
  contents?: Array<{ text: string; mimeType?: string }>;
  messages?: Array<{ content?: { text?: string } }>;
}

interface RpcReply {
  jsonrpc: string;
  id?: number | string;
  result?: RpcResult;
  error?: { code: number; message?: string };
}

async function rpc(
  base: string,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
): Promise<{ status: number; json: RpcReply; response: Response }> {
  const response = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, json: (text ? JSON.parse(text) : {}) as RpcReply, response };
}

describe("MCP Streamable HTTP transport", () => {
  it("requires the bearer token when one is configured and advertises resource metadata", async () => {
    const base = await start("s3cret");
    const denied = await rpc(base, { jsonrpc: "2.0", id: 1, method: "ping" });
    expect(denied.status).toBe(401);
    expect(denied.response.headers.get("www-authenticate")).toContain("resource_metadata=");

    const metadata = await fetch(`${base}/.well-known/oauth-protected-resource`);
    expect(metadata.status).toBe(200);
    expect(await metadata.json()).toMatchObject({
      resource: `${base}/mcp`,
      bearer_methods_supported: ["header"],
    });

    const allowed = await rpc(base, { jsonrpc: "2.0", id: 1, method: "ping" }, { Authorization: "Bearer s3cret" });
    expect(allowed.status).toBe(200);
    expect(allowed.json).toEqual({ jsonrpc: "2.0", id: 1, result: {} });
  });

  it("negotiates the protocol version and does not advertise sampling over HTTP", async () => {
    const base = await start();
    const known = await rpc(base, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } },
    });
    expect(known.status).toBe(200);
    expect(known.json.result?.protocolVersion).toBe("2025-06-18");
    expect(known.json.result?.capabilities).toMatchObject({ tools: {}, resources: {}, prompts: {} });
    expect(known.json.result?.capabilities?.sampling).toBeUndefined();

    const unknown = await rpc(base, {
      jsonrpc: "2.0",
      id: 2,
      method: "initialize",
      params: { protocolVersion: "1999-01-01" },
    });
    expect(unknown.json.result?.protocolVersion).toBe(LATEST_PROTOCOL_VERSION);

    const badHeader = await rpc(
      base,
      { jsonrpc: "2.0", id: 3, method: "ping" },
      { "MCP-Protocol-Version": "1999-01-01" },
    );
    expect(badHeader.status).toBe(400);
  });

  it("lists tools, resources and prompts, and reads schema resources", async () => {
    const base = await start();
    const tools = await rpc(base, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(tools.json.result?.tools?.some((tool) => tool.name === "analyze")).toBe(true);

    const resources = await rpc(base, { jsonrpc: "2.0", id: 2, method: "resources/list" });
    const uris = resources.json.result?.resources?.map((resource) => resource.uri);
    expect(uris).toContain("refract://schemas/evidence-event");
    expect(uris).toContain("refract://schemas/verification-bundle");

    const read = await rpc(base, {
      jsonrpc: "2.0",
      id: 3,
      method: "resources/read",
      params: { uri: "refract://schemas/evidence-event" },
    });
    const schema = JSON.parse(read.json.result?.contents?.[0]?.text ?? "{}");
    expect(read.json.result?.contents?.[0]?.mimeType).toBe("application/schema+json");
    expect(schema.$schema).toContain("json-schema.org");

    const missing = await rpc(base, {
      jsonrpc: "2.0",
      id: 4,
      method: "resources/read",
      params: { uri: "refract://schemas/nope" },
    });
    expect(missing.json.error?.code).toBe(-32002);

    const prompts = await rpc(base, { jsonrpc: "2.0", id: 5, method: "prompts/list" });
    expect(prompts.json.result?.prompts?.map((prompt) => prompt.name)).toContain("review-page");

    const prompt = await rpc(base, {
      jsonrpc: "2.0",
      id: 6,
      method: "prompts/get",
      params: { name: "review-page", arguments: { page: "Earth" } },
    });
    expect(prompt.json.result?.messages?.[0]?.content?.text).toContain('"Earth"');

    const badPrompt = await rpc(base, {
      jsonrpc: "2.0",
      id: 7,
      method: "prompts/get",
      params: { name: "trace-statement", arguments: { page: "Earth" } },
    });
    expect(badPrompt.json.error?.code).toBe(-32602);
  });

  it("answers notifications with 202, serves SSE when asked, and rejects GET streams", async () => {
    const base = await start();
    const notification = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });
    expect(notification.status).toBe(202);

    const sse = await fetch(`${base}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    });
    expect(sse.status).toBe(200);
    expect(sse.headers.get("content-type")).toContain("text/event-stream");
    const sseText = await sse.text();
    expect(sseText.startsWith("event: message\ndata: ")).toBe(true);
    expect(JSON.parse(sseText.split("data: ")[1])).toEqual({ jsonrpc: "2.0", id: 1, result: {} });

    const get = await fetch(`${base}/mcp`);
    expect(get.status).toBe(405);

    const del = await fetch(`${base}/mcp`, { method: "DELETE" });
    expect(del.status).toBe(204);
  });
});
