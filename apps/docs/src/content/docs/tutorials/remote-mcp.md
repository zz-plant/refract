---
title: "Tutorial: Run the MCP server remotely"
description: "Put Refract's MCP server on a machine of your own, behind HTTPS and a token, so agents that aren't on your computer can use it."
---

## Goal

Put Refract's MCP server on a machine of your own, behind HTTPS and a token, so agents
that aren't on your computer can use it. If the agent runs on the same computer as
Refract, you don't need this: [the stdio setup](mcp-agent.md) is one block of
configuration.

You'll need a Linux machine with Docker and Compose, a domain name that points at it,
and ports 80 and 443 open.

## Step 1: Try it on your own machine

From npm:

```bash
export REFRACT_MCP_TOKEN="$(openssl rand -hex 32)"
npx -y @refract-org/cli mcp --http 3000
```

Or from a checkout, with the same token set:

```bash
bun install --frozen-lockfile && bun run build
node packages/cli/dist/src/cli.js mcp --http 3000
```

It prints `Refract MCP server listening on http://127.0.0.1:3000/mcp (Streamable HTTP)`
and runs until you press Ctrl+C. In a second terminal with the same
`REFRACT_MCP_TOKEN`, ask it for its tools:

```bash
curl -s http://127.0.0.1:3000/mcp \
  -H "Authorization: Bearer $REFRACT_MCP_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jq -r '.result.tools[].name'
```

```
analyze
claim
export
cron
classify
get_statement_history
snapshot
review
```

Without the `Authorization` header the reply is a `401`.

## Step 2: Run it behind HTTPS

The server speaks plain HTTP, so put a reverse proxy in front of it to handle HTTPS.
This example uses [Caddy](https://caddyserver.com/), which gets and renews the
certificate itself. Make a directory with three files, and replace `mcp.example.org`
with your domain.

`.env` holds the token. Keep it out of version control:

```bash
echo "REFRACT_MCP_TOKEN=$(openssl rand -hex 32)" > .env
chmod 600 .env
```

`Caddyfile`:

```
mcp.example.org {
    reverse_proxy refract:3000
}
```

`compose.yaml`:

```yaml
services:
  refract:
    image: ghcr.io/zz-plant/refract/cli:latest
    command: ["mcp", "--http", "3000", "--host", "0.0.0.0"]
    environment:
      REFRACT_MCP_TOKEN: ${REFRACT_MCP_TOKEN:?set it in .env}
      REFRACT_MCP_RESOURCE_URL: https://mcp.example.org/mcp
    read_only: true
    tmpfs: ["/tmp"]
    cap_drop: ["ALL"]
    security_opt: ["no-new-privileges:true"]
    restart: unless-stopped

  caddy:
    image: caddy:2
    ports: ["80:80", "443:443"]
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
    restart: unless-stopped

volumes:
  caddy-data:
```

Start it:

```bash
docker compose up -d
docker compose logs refract
```

`refract` has no `ports` entry, so the only way in from outside is through Caddy.

### Which address to bind

| Where the server runs | `--host` |
|---|---|
| On the same machine as the proxy, without a container | Leave it out. The default, `127.0.0.1`, takes connections from that machine only |
| In a container, with the proxy in another | `0.0.0.0`, since `127.0.0.1` inside a container can't be reached from the next one. Don't publish the port |

If you bind anything but loopback without a token, the server prints a warning and
starts anyway.

## Step 3: Check it from outside

From your own computer, with the token from `.env`:

```bash
export REFRACT_MCP_TOKEN=...   # the value in .env
curl -s https://mcp.example.org/mcp \
  -H "Authorization: Bearer $REFRACT_MCP_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"snapshot","arguments":{"page":"Bitcoin","at":"2010-06-21","content":"none"}}}' \
  | jq -r '.result.content[0].text | fromjson | .revisionId'
```

That reads Wikipedia from your server and prints `369431905`, the revision that was live
at the end of that day.

## Step 4: Connect a client

Clients that support Streamable HTTP take the address and the header. In Claude Code:

```bash
claude mcp add --transport http refract https://mcp.example.org/mcp \
  --header "Authorization: Bearer $REFRACT_MCP_TOKEN"
```

For clients configured with JSON, it usually looks like this:

```json
{
  "mcpServers": {
    "refract": {
      "type": "http",
      "url": "https://mcp.example.org/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

Then ask the agent to list Refract's tools, as in [the agent tutorial](mcp-agent.md).

## Settings

| Variable | What it does |
|---|---|
| `REFRACT_MCP_TOKEN` | Every request to `/mcp` has to carry `Authorization: Bearer <token>`. Everyone who connects shares the one token |
| `REFRACT_MCP_RESOURCE_URL` | The public address of `/mcp`, given to clients that look up how to sign in. Set it behind a proxy: without it, the server builds an `http://` address from the request's `Host` header |
| `REFRACT_MCP_AUTHORIZATION_SERVER` | The address of your OAuth authorization server, listed at `/.well-known/oauth-protected-resource`. Refract only advertises it. Checking the tokens is up to the gateway you put in front |
| `REFRACT_MCP_CORS_ORIGIN` | One origin, such as `https://app.example.org`, whose pages may call the server from a browser. Leave it unset for agents and command-line clients |

If you use an OAuth gateway, let it do the checking and leave `REFRACT_MCP_TOKEN` unset,
or have the gateway swap in the shared token before it passes a request on. The server
compares the header with `REFRACT_MCP_TOKEN` and nothing else, so it turns an OAuth
token away while that variable is set.

## Who to give the token to

The tools run with the server's own access, so anyone with the token can:

- make it send requests to any address it can reach, through a tool's `api` or
  `endpoint` parameter;
- read a text file on it as a list of page titles, through `cron`;
- write review reports to any directory it can write to, through `review`.

That's why the example runs Refract in a container of its own with a read-only disk.
Keep it off networks that hold anything private, and give the token only to people and
agents you'd let run commands there. To change the token, edit `.env` and run
`docker compose up -d` again.

With the read-only disk, `review` has nowhere lasting to save. If you want it, add a
volume for its reports and pass that path as `stateDir`.

## What's different over HTTP

- `classify` can't borrow the connected agent's model. Set `REFRACT_INFERENCE_API_KEY`
  on the server if you want to use it.
- Long calls don't report progress, so raise the client's timeout, and the proxy's if it
  has one, before you read a long page history.
- All clients share the server's connection to Wikipedia and
  [its request limit](../../../../../../docs/usage.md).

## If something goes wrong

| You see | Try |
|---|---|
| `401` | The header is missing or the token differs. Compare it with `.env`, then run `docker compose up -d` again |
| `404` | The address has to end in `/mcp` |
| `405` on a `GET` | That's expected: the server answers `POST` only |
| `415` | Send `Content-Type: application/json` |
| `502` from Caddy | Refract isn't running, or it's bound to `127.0.0.1` in its container. Check `docker compose logs refract` |
| No certificate | The domain has to point at this machine, with ports 80 and 443 open. Check `docker compose logs caddy` |

## Next steps

- [MCP tools and protocol](../mcp.md)
- [MCP server for AI coding agents](mcp-agent.md)
- [Security](../security.md)
