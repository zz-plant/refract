# MCP — model context protocol

Connect an AI agent to Refract with `refract mcp`, and it can look up how a page changed on Wikipedia or any other MediaWiki wiki.

## Usage

```bash
# stdio (local clients)
refract mcp

# Streamable HTTP (remote or containerized clients)
refract mcp --http 3000
```

With no flags this starts a server on stdin/stdout that runs until you stop it. With `--http <port>` it serves Streamable HTTP at `http://127.0.0.1:<port>/mcp` (bind another address with `--host 0.0.0.0`). Both transports take JSON-RPC 2.0 requests and return structured responses; HTTP is stateless and holds no session.

For HTTP, set `REFRACT_MCP_TOKEN` to require `Authorization: Bearer <token>` on every `/mcp` request. The server also serves `/.well-known/oauth-protected-resource` for clients that discover authorization servers; set `REFRACT_MCP_AUTHORIZATION_SERVER` to advertise your OAuth authorization server and put an authenticating gateway in front when you need full OAuth. `REFRACT_MCP_CORS_ORIGIN` enables CORS for a specific browser origin. Behind a proxy, set `REFRACT_MCP_RESOURCE_URL` to the public `https://` address of `/mcp`, which that metadata then gives. [Run the MCP server remotely](../apps/docs/src/content/docs/tutorials/remote-mcp.md) is a step-by-step setup with Docker and HTTPS.

## Connecting an AI agent

Use `@refract-org/cli` in the config, since the server is that package's `mcp`
command. The npm package called just `refract` is an unrelated project, so
`npx refract mcp` downloads and runs someone else's code.

`@refract-org/mcp` also ships a `refract-mcp` launcher that runs the same server:
it uses an installed `@refract-org/cli` when one is available and otherwise
fetches it through npx. Prefer `@refract-org/cli` when you want to pin a version.

```json
{
  "mcpServers": {
    "refract": {
      "command": "npx",
      "args": ["-y", "@refract-org/mcp"]
    }
  }
}
```

### Claude Desktop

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

### Cline / VS Code

```json
{
  "mcpServers": {
    "refract": {
      "command": "bunx",
      "args": ["@refract-org/cli", "mcp"]
    }
  }
}
```

With a source checkout instead of npm, point the command at the build:
`"command": "node", "args": ["/path/to/refract/packages/cli/dist/src/cli.js", "mcp"]`.

## Permissions and data boundaries

With stdio, the MCP server is a local stdio process: it opens no port and has no login.
With `--http`, it binds `127.0.0.1` by default and listens on the port you pass; set
`REFRACT_MCP_TOKEN` before binding a non-loopback host. Either way it runs with the
permissions of the user who started it and does not edit wiki pages. MCP sampling is
offered on stdio only; over HTTP, `classify` needs an inference provider
(`REFRACT_INFERENCE_API_KEY`).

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

## Available tools

Answers that quote a page (`analyze`, `claim`, `export`, `snapshot`, `review` and
`get_statement_history`) carry [`attribution`](../apps/docs/src/content/docs/schema.md#credit-attribution): the page, links to it and its history,
and the license, if it's known. An agent that repeats the text should repeat that credit.

### `analyze`

Analyze a MediaWiki page's revision history. Use `from` and `to` for a pinned
range; the default brief run reads a recent window. See [range and depth rules](./usage.md).

| Parameter | Type | Required | Description |
|---|---|---|---|
| `page` | string | ✅ | Page title (e.g., "Bitcoin", "Climate change") |
| `depth` | enum | | `brief` (metadata only), `detailed` (text included), `forensic` (full wikitext) |
| `api` | string | | MediaWiki API base URL. Defaults to English Wikipedia |
| `from` | string | | Start revision ID |
| `to` | string | | End revision ID |
| `since` | string | | Re-observe from ISO timestamp |
| `config` | object | | Analyzer overrides: `similarityThreshold`, `spikeFactor`, `clusterWindowMinutes`, `talkWindowBeforeDays`, `talkWindowAfterDays`, `renameDetection` |

### `claim`

Track text matches across revisions. The result is bounded by the fetched
history and [text-matching rules](./concepts/claim-state-timelines.md#identity-and-matching).

| Parameter | Type | Required | Description |
|---|---|---|---|
| `page` | string | ✅ | Page title |
| `text` | string | ✅ | Claim text to track (partial match supported) |
| `api` | string | | MediaWiki API base URL |

### `export`

Export page analysis as structured JSON.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `page` | string | ✅ | Page title |
| `depth` | enum | | `brief`, `detailed`, or `forensic` |
| `api` | string | | MediaWiki API base URL |
| `since` | string | | Re-observe from ISO timestamp |

### `cron`

Re-observe pages — for scheduled monitoring. Reports each page's event count from a
`brief` analysis of English Wikipedia; it keeps no state between calls and sends no
notifications. `refract cron` on the command line does both.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `pagesFile` | string | ✅ | File path with one page title per line |

### `classify`

Classify one observation boundary. Uses the configured inference provider when an API
key is available, and otherwise asks the connected client through MCP sampling. With
neither a key nor a client that supports sampling, the result has an empty `output` and
a `note` saying no provider is configured; `refract classify` on the command line
applies the boundary's default rule instead. A model's result carries its reply as `answer`, the `model` that gave it, and no
`confidence`.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `boundary` | enum | ✅ | `revert`, `sentence_similarity`, `heuristic`, `template_signal`, or `activity_spike` |
| `input` | object | ✅ | Input data; fields vary by boundary |
| `apiKey` | string | | Inference provider API key (env: `REFRACT_INFERENCE_API_KEY`) |
| `endpoint` | string | | OpenAI-compatible endpoint URL |
| `model` | string | | Model name (default: `gpt-4o-mini`) |

### `get_statement_history`

Track normalized text or partial word matches across revisions. Returns the
passage's transitions, matched revision IDs, timestamps, an overall status, and a
short change summary. A partial match is not a guarantee of equivalent meaning;
state labels summarize the matching rules. See [state labels](./concepts/claim-state-timelines.md#state-labels)
and [transitions](./concepts/claim-state-timelines.md#transitions).

| Parameter | Type | Required | Description |
|---|---|---|---|
| `statement` | string | ✅ | Raw text statement to track |
| `page` | string | ✅ | MediaWiki page title |
| `context` | string | | Optional use-context slug |
| `depth` | enum | | `brief`, `detailed` (default), or `forensic` |
| `api` | string | | MediaWiki API base URL. Defaults to English Wikipedia |
| `limit` | number | | Revisions to read (default 50, or the whole range when both `from` and `to` are given) |
| `from` | number | | Read forward from this revision ID |
| `to` | number | | Read back from this revision ID |

Response fields: `statement`, `page`, `context` (when one was passed), `revisions`, `transitions`, `status` (`present`, `absent`, `modified`, `contested`, or `unknown`), `history_summary`, `latest_revision_id`, `latest_match`, and `caveats`. At `brief` depth a revision is its `revisionId` and `timestamp`, and a transition keeps `kind`, `revisionId`, `timestamp`, `previousRevisionId`, `adjacent`, `heldRevisions`, `endedByRevisionId` and `endedAt`; `detailed` (the default) adds each revision's `section`, `text` and `match` and each transition's full record; `forensic` keeps everything.

### `snapshot`

Return the revision that was live at a date: the newest revision at or before
the end of that date (or the timestamp given), stepping back past a state a
later edit reverted within 48 hours. The same lookup as `refract snapshot`,
returned as JSON.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `page` | string | ✅ | Page title |
| `at` | string | | ISO 8601 date, read to its end in UTC, or timestamp. Defaults to the current time |
| `api` | string | | MediaWiki API base URL. Defaults to English Wikipedia |
| `revisionLimit` | number | | Revisions read on each side of the date to find reverted states (default 10) |
| `content` | enum | | `plain` (markup stripped, default), `wikitext`, or `none` |

Response fields: `pageTitle`, `at`, `cutoff` (the moment read), `revisionId`,
`pageId`, `timestamp`, `daysBeforeTarget` (before `cutoff`), `minor`, `user`,
`size`, `comment`, `skipped` and `restoredBy` when a reverted state was stepped
past, `sections` (heading `level` and `name`), and `text` or `wikitext` as
`content` selects.

### `review`

Save a report of what changed on pages since their last acknowledged review. This
is the [review workflow](./review.md) for an agent, up to the point where a person
acknowledges the report.

| Parameter | Type | Required | Description |
|---|---|---|---|
| `stateDir` | string | ✅ | Absolute path of the review state directory |
| `pages` | string[] | | Page titles to review |
| `api` | string | | MediaWiki API base URL. Defaults to English Wikipedia |
| `from` | number | | Initial comparison baseline for a page with no acknowledged review |
| `limit` | number | | New revisions per page per call (default 200); call again to resume |
| `sample` | boolean | | Review the bundled fictional history offline instead of `pages` |
| `eventTypes` | string[] | | Show only these event types in `view` |
| `section` | string | | Show only events in this section in `view` |
| `text` | string | | Show only events containing this text in `view` |

The response is the saved `refract-review/v1` report with three additions:

- `reportPath`: the saved report on disk. The response lists each page's input
  revisions as `inputRevisionIds`; the saved report keeps their full text.
- `view`: entries that match the filters. `pages` stays unfiltered.
- `acknowledgment`: whether the report can be acknowledged and, when it can,
  the `refract review --ack` command that does so.

**Only a person can acknowledge a report.** Acknowledging it marks every revision
in it as reviewed, including entries hidden by filters, so someone has to have read
it first. No MCP tool does this. Give the person `reportPath` and the command to run
once they've read the report. An incomplete report, or one with a page that failed,
has no command. Call `review` again to pick up where it stopped.

`stateDir` holds `state.json`, `reports/`, and a `.lock` while a call runs. The
tool writes nothing outside it, and requires an absolute path because an MCP
server's working directory is the client's choice. Use the same directory for
the CLI acknowledgment, and a separate one for each independent review.

## Protocol details

- **Transports:** stdio (stdin for requests, stdout for responses) and Streamable HTTP (`POST /mcp`).
- **Protocol versions:** the server negotiates `2025-11-25`, `2025-06-18`, `2025-03-26` and `2024-11-05`, echoing the client's version when supported and otherwise offering `2025-11-25`.
- **Format:** JSON-RPC 2.0. Notifications (no `id`) get no response; over HTTP they return `202` with an empty body. Batch arrays are rejected over HTTP.
- **HTTP responses:** JSON by default; if the client sends `Accept: text/event-stream` without `application/json`, the response is one SSE `message` event. `GET /mcp` returns `405` (no server-initiated stream), `DELETE /mcp` returns `204`, and an unsupported `MCP-Protocol-Version` header returns `400`.
- **Initialization:** Send `tools/list` to discover tools, `tools/call` to invoke, `resources/list`/`resources/read` for schema files, and `prompts/list`/`prompts/get` for ready-made prompts. `ping` returns `{}`.
- **Progress:** on stdio, a `tools/call` whose `params._meta` holds a `progressToken` gets a `notifications/progress` for each step while it runs (a batch of revisions fetched, a retry and its wait, a long wait for a request slot, a page started or done), with the step in `message` and a `progress` count that rises by one each time. A call without a token gets none. HTTP calls do not emit progress notifications.

### Resources

The server publishes the generated JSON Schema files as MCP resources under `refract://schemas/`:

| Resource | Contract |
|---|---|
| `refract://schemas/evidence-event` | `EvidenceEvent` (NDJSON event envelope) |
| `refract://schemas/evidence-bundle` | `refract-evidence-bundle/v1` |
| `refract://schemas/verification-bundle` | `refract-verification-bundle/v1` |
| `refract://schemas/replay-manifest` | `refract-replay-manifest/v1` |
| `refract://schemas/run-receipt` | `refract-run-receipt/v1` |
| `refract://schemas/review-report` | `refract-review/v1` |

### Prompts

| Prompt | Arguments | What it asks the agent to do |
|---|---|---|
| `review-page` | `page`, optional `api` | Use `analyze` on the page, summarize changes with revision IDs and attribution, and leave acknowledgment to a person |
| `trace-statement` | `page`, `statement`, optional `api` | Use `get_statement_history`, report status, transitions, latest match and caveats without overstating coverage |

## Authentication

MCP tools don't take wiki credentials, so they only work on wikis anyone can read
without signing in. For a private wiki, use the CLI with [`--api-key` or `--api-user`](./usage.md#other-mediawiki-instances).
The `apiKey` parameter on `classify` is for the inference provider.

HTTP transport authentication is separate: set `REFRACT_MCP_TOKEN` for a shared bearer token, or place the server behind an OAuth gateway and advertise it with `REFRACT_MCP_AUTHORIZATION_SERVER`. The server exposes `/.well-known/oauth-protected-resource` and returns `401` with `WWW-Authenticate: Bearer resource_metadata=...` when a token is required and missing or wrong.

## Passage matching and latest state

`get_statement_history` now includes `latest_revision_id`, `latest_match`, and
`caveats`. Detailed results retain candidate text and each variant's match kind.
`latest_match` distinguishes exact text, a sentence word-overlap candidate, no
match, and unavailable source text. Status `unknown` covers partial latest
matches or withheld latest text. Disappearance is measured against the latest
fetched revision, not the last historical match.

Use the `review` tool when you need an explicit review baseline; fetching a
statement history does not acknowledge a review.
