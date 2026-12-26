// Per-concept reference pages: every event type, CLI command and MCP tool has
// its own stable URL, listed in the sitemap and in llms.txt / llms-full.txt.
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildReference } from "../reference.mjs";
import { BASE, SITE_URL } from "../site.mjs";
import { DIST_DIR, DOCS_DIR, referenceSlugs } from "./site";

const read = (name: string) => readFileSync(join(DOCS_DIR, name), "utf-8");
const nodes = buildReference({
	cli: read("cli.md"),
	events: read("events.md"),
	mcp: read("mcp.md"),
});

describe("reference pages", () => {
	it("publishes one page per event type, CLI command and MCP tool", async () => {
		const counts = nodes.reduce<Record<string, number>>((acc, node) => {
			acc[node.kind] = (acc[node.kind] ?? 0) + 1;
			return acc;
		}, {});
		expect(counts).toEqual({ event: 27, cli: 20, mcp: 8 });
		for (const node of nodes) {
			const html = await readFile(
				join(DIST_DIR, node.path, "index.html"),
				"utf-8",
			);
			expect(html, node.path).toContain(
				`<link rel="canonical" href="${SITE_URL}${node.path}/"`,
			);
			expect(html, node.path).toContain("data-pagefind-body");
		}
	});

	it("gives each concept page its own title and description", () => {
		expect(new Set(nodes.map((node) => node.description)).size).toBe(
			nodes.length,
		);
		for (const node of nodes) {
			expect(node.description.length, node.path).toBeLessThanOrEqual(160);
			expect(node.description, node.path).not.toMatch(/[`*]/);
		}
	});

	it("links parent reference pages to the concept pages", async () => {
		const events = await readFile(join(DIST_DIR, "events/index.html"), "utf-8");
		expect(events).toContain(`href="${BASE}events/sentence_modified/"`);
		const cli = await readFile(join(DIST_DIR, "cli/index.html"), "utf-8");
		expect(cli).toContain(`href="${BASE}cli/claim/"`);
		const mcp = await readFile(join(DIST_DIR, "mcp/index.html"), "utf-8");
		expect(mcp).toContain(`href="${BASE}mcp/tools/claim/"`);
	});

	it("lists every concept page in the sitemap", async () => {
		const sitemap = await readFile(join(DIST_DIR, "sitemap-0.xml"), "utf-8");
		for (const slug of await referenceSlugs()) {
			expect(sitemap, slug).toContain(`<loc>${SITE_URL}${slug}/</loc>`);
		}
	});

	it("lists every concept page in llms.txt and llms-full.txt", async () => {
		const llms = await readFile(join(DIST_DIR, "llms.txt"), "utf-8");
		const full = await readFile(join(DIST_DIR, "llms-full.txt"), "utf-8");
		expect(llms).toContain("## Event types");
		expect(llms).toContain("## CLI commands");
		expect(llms).toContain("## MCP tools");
		for (const node of nodes) {
			expect(llms, node.path).toContain(
				`[${node.title}](${SITE_URL}${node.path}/)`,
			);
			expect(full, node.path).toContain(`URL: ${SITE_URL}${node.path}/`);
		}
	});

	it("keeps the palette pointing at the concept pages", async () => {
		const data = JSON.parse(
			await readFile(join(DIST_DIR, "palette-index.json"), "utf-8"),
		) as { items: Array<{ kind: string; title: string; href?: string }> };
		const find = (kind: string, title: string) =>
			data.items.find((item) => item.kind === kind && item.title === title);
		expect(find("command", "refract analyze")?.href).toBe(
			`${BASE}cli/analyze/`,
		);
		expect(find("event", "sentence_modified")?.href).toBe(
			`${BASE}events/sentence_modified/`,
		);
		expect(find("mcp", "claim")?.href).toBe(`${BASE}mcp/tools/claim/`);
	});
});
