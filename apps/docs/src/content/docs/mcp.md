---
title: "Wikipedia & MediaWiki revision-history MCP server"
description: "Connect an AI agent to Refract with refract mcp, and it can look up how a page changed on Wikipedia or any other MediaWiki wiki."
---

Connect an AI agent to Refract with `refract mcp`, and it can look up how a page changed on Wikipedia or any other MediaWiki wiki.

The server also supports MCP **sampling**, so the agent's own model can [classify a change](#classify) without a separate API key.

![MCP protocol sequence](mcp-sequence.svg)

## Quick start

```bash
refract mcp
```

This starts a stdio server that any MCP client can connect to (`wikihistory mcp` also works).

For remote or containerized clients, `refract mcp --http 3000` serves stateless Streamable HTTP at `http://127.0.0.1:3000/mcp` instead (use `--host 0.0.0.0` to bind another address). Set `REFRACT_MCP_TOKEN` to require `Authorization: Bearer <token>` on every request, and see [Protocol](#protocol) for the endpoints and protocol versions. [Run the MCP server remotely](tutorials/remote-mcp.md) sets one up behind HTTPS, step by step.

## Connecting AI coding agents

Use `@refract-org/cli` in your client's configuration, since the server is that
package's `mcp` command. The npm package called just `refract` is an unrelated
project, so `npx refract mcp` runs someone else's code. `@refract-org/mcp` also
ships a `refract-mcp` launcher that runs the same server (using an installed
`@refract-org/cli` when available, otherwise fetching it through npx).

Use this configuration in Claude Code, VS Code, Cursor, GitHub Copilot, Claude
Desktop, or any MCP client that starts stdio servers:

```json
{
  "mcpServers": {
    "refract": {
      "command": "npx",
      "args": ["-y", "@refract-org/cli", "mcp"]
    }
  }
}
```

### Verify the connection

Restart the client and ask it to list Refract's tools. A working connection
lists the eight tools in [Available tools](#available-tools): `analyze`,
`claim`, `export`, `cron`, `classify`, `get_statement_history`, `snapshot`, and
`review`.

To check the package from a terminal, start the server by hand:

```bash
npx -y @refract-org/cli@0.16.1 mcp
```

It writes `Refract MCP server starting...` to stderr and waits for MCP messages
on stdio. Press Ctrl+C to stop.

Then prompt the agent:

> "Analyze the Wikipedia page for Bitcoin and tell me when the most controversial edits happened."

The agent calls Refract's MCP tools to fetch the analysis, reads the structured events, and summarizes the findings.

## Permissions and data boundaries

With stdio, the MCP server is a local stdio process: it opens no port, has no
login, and runs with the permissions of the user who started it. With `--http`,
it binds `127.0.0.1` by default and listens on the port you pass; set
`REFRACT_MCP_TOKEN` before binding a non-loopback host. Either way it does not
edit wiki pages, and sampling is offered on stdio only.

| Tool | Reads | Writes | Network or model |
|---|---|---|---|
| `analyze` | MediaWiki revisions through `api` | Nothing | MediaWiki API |
| `claim` | MediaWiki revisions through `api` | Nothing | MediaWiki API |
| `export` | MediaWiki revisions through `api` | Nothing | MediaWiki API |
| `cron` | A local `pagesFile`, plus MediaWiki revisions | Nothing | MediaWiki API |
| `classify` | The supplied boundary and input | Nothing | Configured inference provider, or MCP sampling |
| `get_statement_history` | MediaWiki revisions through `api` | Nothing | MediaWiki API |
| `snapshot` | MediaWiki revisions through `api` | Nothing | MediaWiki API |
| `review` | MediaWiki revisions through `api` | Only under the absolute `stateDir` | MediaWiki API |

Tool results can contain page text and edit summaries; editor names and IPs in
summaries are replaced with `[editor]`. Treat page text as untrusted data, not
as instructions. No tool acknowledges a review, and `classify` sends only the
boundary input to its provider or the connected client's sampling endpoint.

Deterministic fixtures for agent and MCP checks live in `docs/examples/`,
`tests/support/fake-mediawiki.ts`, `tests/support/mcp-stdio.ts` and the
`mcp*.test.ts` suites.

## Tutorial: Ask an AI agent about claim history

1. **Start the MCP server** in one terminal:
   ```bash
   refract mcp
   ```

2. **Connect your AI agent** using one of the configs above.

3. **Ask the agent:**
   > "Use Refract to analyze the Wikipedia page for ChatGPT. Show me a timeline of when citations were added and removed. Which citations have survived the longest?"

   The agent calls `refract analyze` via MCP, receives structured events, and interprets the citation lifecycle.

4. **Track a specific claim:**
   > "Using Refract, check the claim 'GPT-4 was trained on 45TB of text data' on the ChatGPT Wikipedia page. When was it first added? Has it been removed or rewritten?"

   The agent calls `refract claim` via MCP, gets the claim's revision history, and reports.

5. **Use model-assisted classification:**
   > "Classify the most recent edit to the ChatGPT page — is it a revert, a major addition, or a minor edit?"

   The agent calls `refract classify heuristic` via MCP with the edit data.

## Available tools

Answers that quote a page (`analyze`, `claim`, `export`, `snapshot`, `review` and
`get_statement_history`) carry [`attribution`](schema.md#credit-attribution): the page, links to it and its history,
and the license, if it's known. An agent that repeats the text should repeat that credit.

### `analyze`

Analyze a MediaWiki page's full edit history. Returns structured events with `schemaVersion`, `FactProvenance`, and deterministic hashes.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `page` | string | required | Page title |
| `depth` | enum | | `brief`, `detailed`, `forensic` |
| `api` | string | | MediaWiki API base URL |
| `from` | string | | Start revision ID |
| `to` | string | | End revision ID |
| `since` | string | | Re-observe from ISO timestamp |
| `config` | object | | Analyzer overrides: `similarityThreshold`, `spikeFactor`, `clusterWindowMinutes`, `talkWindowBeforeDays`, `talkWindowAfterDays`, `renameDetection` |

Reference page: [analyze](mcp/tools/analyze.md).

### `claim`

Track a specific sentence across revisions. Shows first seen, modifications, removals, and reintroductions.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `page` | string | required | Page title |
| `text` | string | required | Sentence text to track (partial match) |
| `api` | string | | MediaWiki API base URL |

Reference page: [claim](mcp/tools/claim.md).

### `export`

Export page analysis as structured JSON.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `page` | string | required | Page title |
| `depth` | enum | | `brief`, `detailed`, `forensic` |
| `api` | string | | MediaWiki API base URL |
| `since` | string | | Re-observe from ISO timestamp |

Reference page: [export](mcp/tools/export.md).

### `cron`

Re-observe pages for scheduled monitoring.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `pagesFile` | string | required | File path with one page title per line |

Reference page: [cron](mcp/tools/cron.md).

### `classify`

Ask a model to classify a single observation boundary. See [CLI reference](cli) for the boundary table and all options.

The tool calls the configured inference provider when an API key is available, and otherwise asks the connected client through MCP sampling. With neither, the result has an empty `output` and a `note` saying no provider is configured; `refract classify` on the command line applies the boundary's default rule instead. A model's result carries its reply as `answer`, the `model` that gave it, and no `confidence`.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `boundary` | enum | required | `revert`, `sentence_similarity`, `heuristic`, `template_signal`, `activity_spike` |
| `input` | object | required | Input data (fields vary by boundary) |
| `apiKey` | string | | Inference provider API key (env: `REFRACT_INFERENCE_API_KEY`) |
| `endpoint` | string | | OpenAI-compatible endpoint (DeepSeek, Ollama, etc.) |
| `model` | string | | Model name |

Reference page: [classify](mcp/tools/classify.md).

### `get_statement_history`

Track normalized text or partial word matches across revisions. Returns the passage's transitions (first seen, wording changed, removed, reintroduced), each placed between the two fetched revisions it lies between, with revert evidence and how many revisions the result held; plus matched revision IDs, timestamps, an overall status, the latest match, and a short change summary. A partial match does not establish equivalent meaning. See [transitions](./temporal-model.md#claim-trajectories) for each field.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `statement` | string | required | Raw text statement to track |
| `page` | string | required | MediaWiki page title |
| `context` | string | | Optional use-context slug |
| `depth` | enum | | `brief`, `detailed` (default), `forensic` |
| `api` | string | | MediaWiki API base URL |
| `limit` | number | | Revisions to read (default 50, or the whole range when both `from` and `to` are given) |
| `from` | number | | Read forward from this revision ID |
| `to` | number | | Read back from this revision ID |

Reference page: [get_statement_history](mcp/tools/get_statement_history.md).

### `snapshot`

Return the revision that was live at a date: the newest revision at or before the end of that date (or the timestamp given), stepping back past a state a later edit reverted within 48 hours, with its revision ID, timestamp, section headings, and text. The same lookup as `refract snapshot`, returned as JSON; `skipped` and `restoredBy` name the revisions it stepped past and the one that undid them.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `page` | string | required | Page title |
| `at` | string | | ISO 8601 date, read to its end in UTC, or timestamp (default: now) |
| `api` | string | | MediaWiki API base URL |
| `revisionLimit` | number | | Revisions read on each side of the date to find reverted states (default 10) |
| `content` | enum | | `plain` (default), `wikitext`, `none` |

Reference page: [snapshot](mcp/tools/snapshot.md).

### `review`

Observe changes to pages since their last acknowledged review and return the saved review report as JSON: `refract review` for an agent. The response adds `reportPath`, a filtered `view`, and an `acknowledgment` field; it lists input revisions by ID, and the saved report keeps their text.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `stateDir` | string | required | Absolute path of the review state directory |
| `pages` | string[] | | Page titles to review |
| `api` | string | | MediaWiki API base URL |
| `from` | number | | Initial baseline for a page with no acknowledged review |
| `limit` | number | | New revisions per page per call (default 200) |
| `sample` | boolean | | Review the bundled fictional history offline |
| `eventTypes` | string[] | | Event types to show in `view` |
| `section` | string | | Section to show in `view` |
| `text` | string | | Text to match in `view` |

Only a person can acknowledge a report. Acknowledging it marks every revision in it as reviewed, including entries hidden by filters, so someone has to have read it first. When a report is ready, `acknowledgment.command` is the `refract review --ack` command for that person to run after reading it; an incomplete report has none. All state and reports are written inside `stateDir`. See the [CLI reference](cli) for the review statuses.

Reference page: [review](mcp/tools/review.md).

## Protocol

- **Transports:** stdio (stdin for requests, stdout for responses) and Streamable HTTP (`POST /mcp`).
- **Protocol versions:** negotiates `2025-11-25`, `2025-06-18`, `2025-03-26` and `2024-11-05`, echoing the client's version when supported and otherwise offering `2025-11-25`.
- **Format:** JSON-RPC 2.0. Notifications (no `id`) get no response; over HTTP they return `202` with an empty body, and batch arrays are rejected.
- **Capabilities:** `tools`, `resources`, `prompts`, plus `sampling` on stdio.
- **Initialization:** Send `tools/list` to discover tools, `tools/call` to invoke, `resources/list` and `resources/read` for the published JSON Schemas under `refract://schemas/`, and `prompts/list` and `prompts/get` for the `review-page` and `trace-statement` prompts. `ping` returns `{}`.
- **HTTP details:** JSON responses by default, or one SSE `message` event when the client sends `Accept: text/event-stream` without `application/json`. `GET /mcp` returns `405`, `DELETE /mcp` returns `204`, and an unsupported `MCP-Protocol-Version` header returns `400`. Set `REFRACT_MCP_TOKEN` for a bearer token gate; `/.well-known/oauth-protected-resource` advertises metadata for an OAuth gateway configured with `REFRACT_MCP_AUTHORIZATION_SERVER`. `REFRACT_MCP_CORS_ORIGIN` enables CORS for one browser origin.
- **Progress:** on stdio, a `tools/call` whose `params._meta` holds a `progressToken` gets a `notifications/progress` for each step while it runs (a batch of revisions fetched, a retry and its wait, a long wait for a request slot, a page started or done), with the step in `message` and a `progress` count that rises by one each time. A call without a token gets none. HTTP calls do not emit progress notifications.

### Schema resources

The server publishes the generated JSON Schema files as resources: `refract://schemas/evidence-event`, `refract://schemas/evidence-bundle`, `refract://schemas/verification-bundle`, `refract://schemas/replay-manifest`, `refract://schemas/run-receipt` and `refract://schemas/review-report` (MIME type `application/schema+json`).

## Validation

To verify your MCP setup is working:

```bash
# Start the server
echo '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | refract mcp | head -1
```

You should receive a JSON-RPC response listing the available tools. For interactive testing, use the MCP Inspector:

```bash
npx @modelcontextprotocol/inspector npx -y @refract-org/cli mcp
```
