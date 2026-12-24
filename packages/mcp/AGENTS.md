# mcp — Agent Instructions

The MCP tools: their names, descriptions and parameters, and a server for code that starts one itself.

- **`refract mcp` runs the server in `packages/cli/src/commands/mcp.ts`,** with `TOOLS` from here. A change to a tool usually needs both files.
- **Descriptions are read by agents choosing a tool.** Say what comes back and what the tool can't tell them.
- **`review` never acknowledges a report.** A person does that from the command line, after reading it.
- **`classify` is the only tool that may use a model.**
- **Nothing but JSON-RPC goes to stdout.** A stray `console.log` breaks the connection.

After changing `TOOLS`, run `bun run fix` to update the pages that list the tools. [The recipe](../../docs/contributor-recipes.md#an-mcp-tool-or-a-parameter-on-one) has the rest.
