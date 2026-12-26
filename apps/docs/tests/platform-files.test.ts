// Static files and feeds the site publishes outside its HTML pages.
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DIST_DIR, REPO_DIR } from "./site";

describe("published platform files", () => {
	it("publishes .nojekyll so dot directories are served", async () => {
		expect(existsSync(join(DIST_DIR, ".nojekyll"))).toBe(true);
	});

	it("publishes robots.txt, security.txt and the MCP server card", async () => {
		const robots = await readFile(join(DIST_DIR, "robots.txt"), "utf-8");
		expect(robots).toContain(
			"Sitemap: https://zz-plant.github.io/refract/sitemap-index.xml",
		);
		// GitHub Pages does not serve dot directories, so these sit at
		// non-dot paths.
		const security = await readFile(join(DIST_DIR, "security.txt"), "utf-8");
		expect(security).toContain("Contact: mailto:security@nextconsensus.com");
		const card = JSON.parse(
			await readFile(join(DIST_DIR, "mcp/server-card.json"), "utf-8"),
		);
		expect(card).toEqual(
			JSON.parse(
				readFileSync(
					join(REPO_DIR, ".well-known/mcp/server-card.json"),
					"utf-8",
				),
			),
		);
	});

	it("publishes an RSS feed for the changelog and links it in the head", async () => {
		const feed = await readFile(join(DIST_DIR, "feed.xml"), "utf-8");
		expect(feed).toContain('<rss version="2.0">');
		expect(feed).toContain("Refract changelog");
		expect(feed).toContain("/releases/tag/v");
		const home = await readFile(join(DIST_DIR, "index.html"), "utf-8");
		expect(home).toContain(
			'<link rel="alternate" type="application/rss+xml" title="Refract changelog" href="https://zz-plant.github.io/refract/feed.xml"',
		);
	});
});
