# List Refract in the MCP directories

The [official MCP registry](https://registry.modelcontextprotocol.io/v0/servers?search=io.github.zz-plant/refract) already lists Refract as `io.github.zz-plant/refract`, and each release updates it. The directories below keep their own lists. This is what each one asked for on 29 December 2026.

| Directory | Listed? | What it takes |
|---|---|---|
| Glama | No | A Glama account and the repository address. Free |
| awesome-mcp-servers | No | A pull request with one line. It has to link to the Glama listing, so do Glama first. Free |
| PulseMCP | No | The address of an AI catalog, which describes hosted servers. Refract runs on the reader's computer, so it has nothing to submit until there is a hosted one |
| mcp.so | Not checked | $69 or more for a listing |
| Smithery | Not checked | No way in. Accounts closed on 31 October 2026, and the site now shows a chosen set of hosted servers |

## 1. Glama

1. Sign in at [glama.ai](https://glama.ai/mcp/servers) with the `zz-plant` GitHub account. [`glama.json`](../../glama.json) names it as the maintainer.
2. Select **Add Server** and give the repository address, `https://github.com/zz-plant/refract`.
3. If it asks for a name and description, use the ones below.
4. Check that `https://glama.ai/mcp/servers/zz-plant/refract` opens and lists the eight tools.

## 2. awesome-mcp-servers

Its [contributing guide](https://github.com/punkpeye/awesome-mcp-servers/blob/main/CONTRIBUTING.md) asks for a link back to the Glama listing from this project first.

1. Add the Glama badge to this repository's README:

   ```markdown
   [![Refract on Glama](https://glama.ai/mcp/servers/zz-plant/refract/badges/score.svg)](https://glama.ai/mcp/servers/zz-plant/refract)
   ```

2. Fork [punkpeye/awesome-mcp-servers](https://github.com/punkpeye/awesome-mcp-servers) and add this line under **Research**, in alphabetical order:

   ```markdown
   - [zz-plant/refract](https://github.com/zz-plant/refract) [![zz-plant/refract MCP server](https://glama.ai/mcp/servers/zz-plant/refract/badges/score.svg)](https://glama.ai/mcp/servers/zz-plant/refract) 📇 🏠 🍎 🪟 🐧 - See how a Wikipedia or other MediaWiki page changed: which sentences, citations and sections were added, reworded or removed, and at which revision. Runs locally, with no API key.
   ```

3. Open the pull request, and say in it that the README links to the Glama listing.

## Text to use anywhere else

The name and description match [`server.json`](../../server.json).

- **Name:** Refract
- **Description:** git log for public knowledge: typed events for changed sentences, citations, and structure.
- **Command:** `npx -y @refract-org/cli mcp`
- **Tools:** `analyze`, `claim`, `export`, `cron`, `classify`, `get_statement_history`, `snapshot`, `review`
- **Docs:** <https://zz-plant.github.io/refract/mcp/>
- **License:** AGPL-3.0

The npm package called just `refract` is someone else's project, so give the full package name.

## Afterwards

Link the listings from [`docs/mcp.md`](../mcp.md) and the [docs site's MCP page](../../apps/docs/src/content/docs/mcp.md), then close issue 209.
