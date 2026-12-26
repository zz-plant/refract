// Loads one content entry per per-concept reference page from the reference
// Markdown in src/content/docs/, rendered through Astro's Markdown pipeline.
import { readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Loader } from "astro/loaders";
import { buildReference } from "../../reference.mjs";

const SOURCES = {
	cli: "cli.md",
	events: "events.md",
	mcp: "mcp.md",
};

export function referenceLoader(): Loader {
	return {
		name: "refract-reference",
		load: async ({
			config,
			parseData,
			renderMarkdown,
			store,
			generateDigest,
		}) => {
			const docsDir = join(fileURLToPath(config.root), "src/content/docs");
			const bodies = Object.fromEntries(
				await Promise.all(
					Object.entries(SOURCES).map(async ([kind, file]) => [
						kind,
						await readFile(join(docsDir, file), "utf-8"),
					]),
				),
			);
			const nodes = buildReference({
				cli: bodies.cli,
				events: bodies.events,
				mcp: bodies.mcp,
			});

			// Drop entries for commands, tools or events that no longer exist.
			store.clear();

			for (const node of nodes) {
				const id = node.path;
				const filePath = relative(
					fileURLToPath(config.root),
					join(docsDir, node.source),
				);
				const rendered = await renderMarkdown(node.markdown, {
					fileURL: pathToFileURL(join(docsDir, node.source)),
				});
				store.set({
					id,
					data: await parseData({
						id,
						data: {
							kind: node.kind,
							slug: node.slug,
							title: node.title,
							description: node.description,
							source: node.source,
						},
						filePath,
					}),
					body: node.markdown,
					filePath,
					digest: generateDigest(node.markdown),
					rendered,
				});
			}
		},
	};
}
