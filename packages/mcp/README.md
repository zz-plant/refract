# @refract-org/mcp

The tools behind `refract mcp`. With them, an AI agent can look up how a page on Wikipedia or another MediaWiki wiki changed, with the revision ID for each change.

The package ships the tools, prompts and protocol helpers behind `refract mcp`, plus a
`refract-mcp` launcher. The launcher runs the server from an installed `@refract-org/cli`
when one is available, and otherwise fetches the CLI through npx:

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

To pin a CLI version, use `@refract-org/cli` directly:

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

Name the scoped package: the unscoped npm package `refract` is an unrelated project.

## Tools

| Tool | What it does |
|------|--------------|
| `analyze` | Returns a page's event stream: claims, citations, sections, templates, categories, wikilinks, and reverts |
| `claim` | Tracks a sentence across revisions: when it appeared, was removed, or returned |
| `get_statement_history` | Tracks a statement on a page by normalized text, or by sentence word overlap as a partial match: each transition between the revisions it lies between, with revert evidence and how long it held, an overall status, and a short change summary |
| `export` | Returns all events as structured JSON |
| `cron` | Reads a pages file, runs analysis once, and reports new events |
| `snapshot` | Returns the revision live at a date, with its ID, section headings, and text |
| `review` | Returns a saved report of what changed on pages since their last acknowledged review; a person acknowledges it from the CLI |
| `classify` | Asks a model to classify one observation boundary; it is the only tool that uses a model |

[MCP setup and parameters](https://zz-plant.github.io/refract/mcp/) · [Repository](https://github.com/zz-plant/refract)
