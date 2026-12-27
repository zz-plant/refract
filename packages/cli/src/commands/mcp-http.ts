import { timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dispatchMcpRequest, type McpRequest, type McpResponse, SUPPORTED_PROTOCOL_VERSIONS } from "./mcp.js";

const MAX_BODY_BYTES = 1024 * 1024;

export interface McpHttpOptions {
  port: number;
  host?: string;
  /** When set, every /mcp request must carry `Authorization: Bearer <token>`. */
  token?: string;
  /** Advertised in oauth-protected-resource metadata so clients can discover an authorization server. */
  authorizationServer?: string;
  /** External URL of the /mcp endpoint, for oauth-protected-resource metadata. Derived from Host when omitted. */
  resourceUrl?: string;
  corsOrigin?: string;
  log?: (line: string) => void;
}

function constantTimeEquals(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(text),
    ...headers,
  });
  res.end(text);
}

function rpcError(id: number | string | null, code: number, message: string): Record<string, unknown> {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Request body too large"), { code: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function requestUrl(req: IncomingMessage, options: McpHttpOptions): string {
  if (options.resourceUrl) return options.resourceUrl;
  const host = req.headers.host ?? `${options.host ?? "127.0.0.1"}:${options.port}`;
  return `http://${host}/mcp`;
}

function protectedResourceMetadata(req: IncomingMessage, options: McpHttpOptions): Record<string, unknown> {
  return {
    resource: requestUrl(req, options),
    bearer_methods_supported: ["header"],
    ...(options.authorizationServer ? { authorization_servers: [options.authorizationServer] } : {}),
  };
}

/**
 * Create the Streamable HTTP MCP server without listening. The server is
 * stateless: each POST /mcp carries one JSON-RPC message (or notification) and
 * gets a JSON response (or a single SSE event when the client asks only for
 * text/event-stream). GET /mcp returns 405 because no server-initiated stream
 * is offered; DELETE /mcp ends nothing and returns 204.
 */
export function createMcpHttpServer(options: McpHttpOptions): Server {
  const log = options.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  const token = options.token ?? process.env.REFRACT_MCP_TOKEN;
  const authorizationServer = options.authorizationServer ?? process.env.REFRACT_MCP_AUTHORIZATION_SERVER;
  const resourceUrl = options.resourceUrl ?? process.env.REFRACT_MCP_RESOURCE_URL;
  const corsOrigin = options.corsOrigin ?? process.env.REFRACT_MCP_CORS_ORIGIN;
  const resolved: McpHttpOptions = {
    ...options,
    authorizationServer,
    resourceUrl,
    corsOrigin,
    ...(options.token ? { token } : {}),
  };

  const corsHeaders = (): Record<string, string> =>
    corsOrigin
      ? {
          "Access-Control-Allow-Origin": corsOrigin,
          "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization, Accept, MCP-Protocol-Version",
          Vary: "Origin",
        }
      : {};

  const unauthorized = (req: IncomingMessage, res: ServerResponse): void => {
    const metadata = `${requestUrl(req, resolved).replace(/\/mcp$/, "")}/.well-known/oauth-protected-resource`;
    sendJson(res, 401, rpcError(null, -32001, "Unauthorized: send Authorization: Bearer <token>"), {
      ...corsHeaders(),
      "WWW-Authenticate": `Bearer realm="refract-mcp", resource_metadata="${metadata}"`,
    });
  };

  return createServer(async (req, res) => {
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

    if (method === "OPTIONS") {
      res.writeHead(204, corsHeaders());
      res.end();
      return;
    }

    if (
      url.pathname === "/.well-known/oauth-protected-resource" ||
      url.pathname === "/.well-known/oauth-protected-resource/mcp"
    ) {
      sendJson(res, 200, protectedResourceMetadata(req, resolved), corsHeaders());
      return;
    }

    if (url.pathname !== "/mcp") {
      sendJson(res, 404, { error: "Not found. The MCP endpoint is /mcp." }, corsHeaders());
      return;
    }

    if (token) {
      const header = req.headers.authorization ?? "";
      const presented = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
      if (!presented || !constantTimeEquals(presented, token)) {
        log(`MCP HTTP ${method} ${url.pathname} -> 401`);
        unauthorized(req, res);
        return;
      }
    }

    if (method === "GET") {
      sendJson(
        res,
        405,
        { error: "This MCP server does not offer a GET event stream. POST JSON-RPC requests to /mcp." },
        { ...corsHeaders(), Allow: "POST, DELETE, OPTIONS" },
      );
      return;
    }

    if (method === "DELETE") {
      res.writeHead(204, corsHeaders());
      res.end();
      return;
    }

    if (method !== "POST") {
      sendJson(res, 405, { error: "Method not allowed" }, { ...corsHeaders(), Allow: "POST, DELETE, OPTIONS" });
      return;
    }

    const protocolHeader = req.headers["mcp-protocol-version"];
    if (
      typeof protocolHeader === "string" &&
      protocolHeader &&
      !(SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(protocolHeader)
    ) {
      sendJson(res, 400, rpcError(null, -32600, `Unsupported MCP-Protocol-Version: ${protocolHeader}`), corsHeaders());
      return;
    }

    const contentType = req.headers["content-type"] ?? "";
    if (!contentType.toLowerCase().includes("application/json")) {
      sendJson(res, 415, rpcError(null, -32600, "Content-Type must be application/json"), corsHeaders());
      return;
    }

    const accept = String(req.headers.accept ?? "*/*").toLowerCase();
    const acceptsJson = accept.includes("application/json") || accept.includes("*/*");
    const acceptsSse = accept.includes("text/event-stream");
    if (!acceptsJson && !acceptsSse) {
      sendJson(
        res,
        406,
        rpcError(null, -32600, "Accept must include application/json or text/event-stream"),
        corsHeaders(),
      );
      return;
    }

    let body: string;
    try {
      body = await readBody(req);
    } catch (err) {
      const status = (err as { code?: number }).code === 413 ? 413 : 400;
      sendJson(res, status, rpcError(null, -32600, (err as Error).message), corsHeaders());
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      sendJson(res, 400, rpcError(null, -32700, "Parse error: body is not JSON"), corsHeaders());
      return;
    }

    if (Array.isArray(parsed)) {
      sendJson(
        res,
        400,
        rpcError(null, -32600, "Batch requests are not supported by MCP 2025-06-18 and later"),
        corsHeaders(),
      );
      return;
    }
    if (
      !parsed ||
      typeof parsed !== "object" ||
      (parsed as { jsonrpc?: unknown }).jsonrpc !== "2.0" ||
      typeof (parsed as { method?: unknown }).method !== "string"
    ) {
      sendJson(
        res,
        400,
        rpcError((parsed as { id?: number | string } | null)?.id ?? null, -32600, "Invalid JSON-RPC request"),
        corsHeaders(),
      );
      return;
    }

    const request = parsed as McpRequest;
    let response: McpResponse | null;
    try {
      response = await dispatchMcpRequest(request, { transport: "http" });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log(`MCP HTTP error: ${message}`);
      response = {
        jsonrpc: "2.0",
        id: request.id ?? null,
        error: { code: -32603, message: `Internal error: ${message}` },
      } as McpResponse;
    }

    log(`MCP HTTP ${method} ${url.pathname} ${request.method} -> ${response ? "200" : "202"}`);
    if (!response) {
      res.writeHead(202, corsHeaders());
      res.end();
      return;
    }

    if (acceptsSse && !acceptsJson) {
      const payload = `event: message\ndata: ${JSON.stringify(response)}\n\n`;
      res.writeHead(200, {
        ...corsHeaders(),
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.end(payload);
      return;
    }

    sendJson(res, 200, response, corsHeaders());
  });
}

/** Start the Streamable HTTP MCP server and keep running until SIGINT or SIGTERM. */
export async function runMcpHttpServer(options: McpHttpOptions): Promise<void> {
  const host = options.host ?? "127.0.0.1";
  const server = createMcpHttpServer({ ...options, host });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, host, () => resolve());
  });
  const address = server.address();
  const port = address && typeof address === "object" ? address.port : options.port;
  process.stderr.write(`Refract MCP server listening on http://${host}:${port}/mcp (Streamable HTTP)\n`);
  if (
    !(options.token ?? process.env.REFRACT_MCP_TOKEN) &&
    host !== "127.0.0.1" &&
    host !== "localhost" &&
    host !== "::1"
  ) {
    process.stderr.write(
      "Warning: listening beyond loopback without REFRACT_MCP_TOKEN; put an authenticating proxy in front or set the token.\n",
    );
  }
  await new Promise<void>((resolve) => {
    const shutdown = () => server.close(() => resolve());
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  });
}
