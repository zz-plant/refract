# Recipes for changing Refract

Every file to change for the additions people make most often. `bun run fix` handles the generated files, so run it after the code changes and before you edit the docs by hand. Finish with `bun run ci`.

Check [the repository boundary](./repository-boundary.md) before you add anything that says what a change means, as opposed to what changed.

## A flag on an existing command

1. Add `.option(…)` to the command in `packages/cli/src/program/`, and read it in the command's action. The work goes in `packages/cli/src/commands/<command>.ts`, and the action calls it.
2. Test it in `packages/cli/src/__tests__/`. Call the command's function where you can. Start the built CLI only when the test is about exit codes, output streams or the process itself.
3. Run `bun run fix`. It adds a row to `apps/docs/src/content/docs/cli.md` with the text from `--help`.
4. Improve that row if a reader needs more than `--help` says, such as a default the program works out or a flag it can't be used with. Later runs keep your wording.
5. Mention the flag in `packages/cli/README.md` only if most people will want it.

If the flag also makes sense for agents, add the matching parameter to the MCP tool, as below.

## A command

1. Write `packages/cli/src/commands/<name>.ts`, exporting a `run<Name>` function that takes plain arguments.
2. Register it in the file in `packages/cli/src/program/` that fits it best. Wrap it in `withGlobal` if it reads a wiki, so it accepts `--api` and the sign-in flags, and in `withAnalyzerConfig` if it runs the analyzers.
3. Run `bun run fix`. It adds a section to `cli.md` and a row to the CLI's README. Write a sentence or two and an example in the new section. The docs site builds `/cli/<command>/` from that section automatically.
4. If the command prints page text, print the credit for it too, with `attributionFor` and `attributionLines` from `packages/cli/src/attribution.ts`.

## An MCP tool, or a parameter on one

1. Add it to `TOOLS` in `packages/mcp/src/index.ts`. The description is what an agent reads to choose the tool, so say what it returns.
2. Handle it in both servers: `handleToolCall` in `packages/cli/src/commands/mcp.ts`, which is the one `refract mcp` runs, and `handleToolCall` in `packages/mcp/src/index.ts`, for code that starts the server itself.
3. Test it in `packages/cli/src/__tests__/mcp.test.ts`.
4. Run `bun run fix`. It updates both MCP pages, the MCP README, the agent skill and `.well-known/mcp/server-card.json`. Improve the new text where the schema's description says too little. The docs site builds `/mcp/tools/<tool>/` from that section automatically.
5. A new tool also goes in the list of tools in `AGENTS.md`.

## An analyzer that emits event types Refract already has

1. Write `packages/analyzers/src/<name>.ts`. It takes revisions and returns events: no network, files or model.
2. Export it from `packages/analyzers/src/index.ts`, with a doc comment. The API reference is built from those comments, and `check:api` fails on an export without one.
3. Test it in `packages/analyzers/src/__tests__/<name>.test.ts`.
4. If `refract analyze` should run it, call it from `packages/cli/src/commands/analyze.ts`, after `buildRevisionEvents`.
5. Add a case to `benchmarkPages()` in `packages/eval/src/index.ts`.
6. Run `bun run fix`, and look at the diff in `docs/examples/`. A change there is a change in what people get.

The [custom analyzer tutorial](https://zz-plant.github.io/refract/tutorials/custom-analyzer/) goes through one from start to finish.

## An event type

An event type is part of the published format, so read [SCHEMA_VERSIONING.md](../SCHEMA_VERSIONING.md) first. The viewer's build, the JSON Schema enum test and `bun run check:schema` all notice a missing one.

In the code:

1. `packages/evidence-graph/src/schemas/evidence.ts`: add it to `EVENT_TYPES` (the `EventType` union is derived from it), and raise `EVENT_SCHEMA_VERSION`, unless the version there hasn't been released yet.
2. The analyzer that emits it, as above.
3. `packages/cli/src/render.ts`: give it an icon in `eventIcon` and a name in `eventLabel`.
4. `packages/cli/src/html-renderer.ts`: give it a color.
5. `apps/ui/src/types.ts`: add it to `EVENT_TYPE_RECORD`. Then run `bun run build` and `bun run test` in `apps/ui`.
6. `packages/analyzers/src/observation-differ.ts`: change this only if two events of the type can share revisions and a section, because `refract cron` would count them as one.

In the docs:

1. `docs/events.md` and `apps/docs/src/content/docs/events.md`: what triggers it, and what each of its facts means. Link the new row in the apps page to `events/<type>.md`; the docs site builds `/events/<type>/` from it.
2. `apps/docs/src/content/docs/schema.md`: the type itself, and a row in the version table. `SCHEMA_VERSIONING.md` has the same table.
3. `skills/refract/SKILL.md` and `skills/refract/references/types.md`.
4. The number of event types, which several pages state: `grep -rnE "[0-9]+ (event )?types" apps/docs/src skills`. A test in `apps/docs/tests/claims-e2e.test.ts` counts them too.

Then run `bun run fix`, because it regenerates the JSON Schema files and the schema version is in every captured example, and run the checks in `apps/docs` as well. `bun run check:schema` validates every captured event against the generated schema.

## A request to a wiki

1. Add a method to `MediaWikiClient` in `packages/ingestion/src/mediawiki-client.ts`. Send the request with the client's `getJson`, which keeps to the rate limit and retries, and not with the global `fetch`.
2. Teach `tests/support/fake-mediawiki.ts` the reply, and test the method against it.
3. Add a `describeLive` test that checks the real reply has the fields you read. See [Tests and the network](../AGENTS.md#tests-and-the-network).
