---
title: "Use Refract from an agent"
description: "Refract ships agent-readable documentation, an MCP server, and copyable prompts for every command and code block."
---

Refract ships agent-readable documentation, an MCP server, and copyable prompts for every command and code block.

## Read the docs as text

- [llms.txt](llms.txt) lists the pages an agent needs, with one-line notes.
- [llms-full.txt](llms-full.txt) is the Markdown source of every page, with links made absolute.
- [MCP server](mcp.md) documents the stdio server and its eight tools.
- [CLI reference](cli.md) lists every command and flag.

## Connect an agent

Add the Refract MCP server to Claude Code, VS Code, Cursor, GitHub Copilot,
Claude Desktop, or any MCP client that starts stdio servers:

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

Then ask the agent to analyze a page, track a claim, or review changes since the
last acknowledged report. Refract returns structured events; the agent reads
them and decides what they mean. The [MCP tutorial](tutorials/mcp-agent.md) walks
through the full flow.

## Install the skill

Refract also ships an agent skill in [`skills/refract`](https://github.com/zz-plant/refract/tree/main/skills/refract). Install it with the skills CLI:

```bash
npx skills add zz-plant/refract -g
```

Or copy it by hand: `cp -R skills/refract ~/.claude/skills/`.

## Copy a block as a prompt

Every code block has a Copy prompt button beside Copy. It copies the block
together with the page title and URL, so an agent gets the command or
configuration in context.

Press Cmd+K (or Ctrl+K) on any page to open the command palette: pages, CLI
commands, event types, MCP tools, and actions in one list.
