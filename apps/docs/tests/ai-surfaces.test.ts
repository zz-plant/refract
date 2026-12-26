// The site's AI-facing primitives: command palette, copy-as-agent-prompt,
// the agents guide, the footer links and the MCP connection instructions.
import { existsSync, readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BASE } from "../site.mjs";
import { DIST_DIR, findFiles } from "./site";

interface PaletteItem {
	kind: string;
	title: string;
	subtitle?: string;
	href?: string;
	copy?: string;
}

async function paletteItems(): Promise<PaletteItem[]> {
	const data = JSON.parse(
		await readFile(join(DIST_DIR, "palette-index.json"), "utf-8"),
	) as { items: PaletteItem[] };
	return data.items;
}

describe("command palette", () => {
	it("publishes an index of actions, commands, MCP tools, events and pages", async () => {
		const items = await paletteItems();
		const kinds = new Set(items.map((item) => item.kind));
		expect(kinds).toEqual(
			new Set(["action", "command", "mcp", "event", "page"]),
		);
		expect(
			items.some(
				(item) => item.kind === "command" && item.title === "refract analyze",
			),
		).toBe(true);
		expect(
			items.some(
				(item) =>
					item.kind === "action" &&
					item.title === "Copy MCP server config" &&
					item.copy?.includes("@refract-org/cli"),
			),
		).toBe(true);
		expect(
			items.some(
				(item) => item.kind === "mcp" && item.title === "get_statement_history",
			),
		).toBe(true);
		expect(
			items.some(
				(item) => item.kind === "event" && item.title === "sentence_modified",
			),
		).toBe(true);
		expect(
			items.some(
				(item) => item.kind === "page" && item.title === "Agents guide",
			),
		).toBe(false);
		expect(
			items.some(
				(item) =>
					item.kind === "page" && item.title === "Use Refract from an agent",
			),
		).toBe(true);
	});

	it("links every indexed target to a built page or file", async () => {
		const items = await paletteItems();
		for (const item of items) {
			if (!item.href) continue;
			const [pathPart, hash] = item.href.split("#");
			const pathOnly = (pathPart ?? "").split("?")[0] ?? "";
			expect(pathOnly.startsWith(BASE), item.href).toBe(true);
			let disk = join(DIST_DIR, pathOnly.slice(BASE.length));
			if (existsSync(disk) && statSync(disk).isDirectory()) {
				disk = join(disk, "index.html");
			}
			expect(existsSync(disk), item.href).toBe(true);
			if (hash) {
				expect(readFileSync(disk, "utf-8"), item.href).toContain(
					`id="${hash}"`,
				);
			}
		}
	});

	it("renders the palette, shortcut sheet and hint on pages", async () => {
		for (const slug of ["index", "quickstart", "cli", "mcp"]) {
			const file =
				slug === "index"
					? join(DIST_DIR, "index.html")
					: join(DIST_DIR, slug, "index.html");
			const html = await readFile(file, "utf-8");
			expect(html, slug).toContain('id="command-palette"');
			expect(html, slug).toContain('id="command-palette-input"');
			expect(html, slug).toContain('id="shortcut-dialog"');
			expect(html, slug).toContain('class="cmd-hint"');
		}
	});

	it("bundles the palette and copy-as-agent-prompt script", async () => {
		const scripts = await findFiles(join(DIST_DIR, "_astro"), ".js");
		const code = (
			await Promise.all(scripts.map((file) => readFile(file, "utf-8")))
		).join("\n");
		expect(code).toContain("palette-index.json");
		expect(code).toContain("copy-prompt-btn");
		expect(code).toContain("Copy prompt");
		expect(code).toContain("pagefind/pagefind.js");
	});
});

describe("agent surfaces", () => {
	it("links to the agents guide and machine-readable docs from every page", async () => {
		const html = await readFile(
			join(DIST_DIR, "quickstart/index.html"),
			"utf-8",
		);
		expect(html).toContain('class="agent-footer not-content"');
		expect(html).toContain(`href="${BASE}agents/"`);
		expect(html).toContain(`href="${BASE}llms.txt"`);
		expect(html).toContain(`href="${BASE}llms-full.txt"`);
		expect(html).toContain("Copy MCP config");
		expect(html).toContain("data-copy-text");
	});

	it("publishes the agents guide and lists it in llms.txt", async () => {
		const page = await readFile(join(DIST_DIR, "agents/index.html"), "utf-8");
		expect(page).toContain("Use Refract from an agent");
		expect(page).toContain("Copy a block as a prompt");
		const llms = await readFile(join(DIST_DIR, "llms.txt"), "utf-8");
		expect(llms).toContain(
			"[Use Refract from an agent](https://zz-plant.github.io/refract/agents/)",
		);
		const full = await readFile(join(DIST_DIR, "llms-full.txt"), "utf-8");
		expect(full).toContain("URL: https://zz-plant.github.io/refract/agents/");
	});

	it("shows the agent callout and status chips on the home page", async () => {
		const home = await readFile(join(DIST_DIR, "index.html"), "utf-8");
		expect(home).toContain('class="status-chips not-content"');
		expect(home).toContain('class="agent-callout not-content"');
		expect(home).toContain("For agents");
	});

	it("gives the MCP page one client config and a verification step", async () => {
		const mcp = await readFile(join(DIST_DIR, "mcp/index.html"), "utf-8");
		expect(mcp).toContain("Verify the connection");
		expect(mcp).toContain('href="#available-tools"');
		expect(mcp).toContain("Refract MCP server starting...");
		// One shared config block instead of three near-identical ones.
		const configBlocks = mcp.match(/mcpServers/g) ?? [];
		expect(configBlocks.length).toBeGreaterThan(0);
		expect(mcp).not.toContain("### Claude Code");
		expect(mcp).not.toContain("### Claude Desktop");
	});
});

describe("Apple platform support", () => {
	it("sets iPhone metadata and a safe-area viewport on every page", async () => {
		const html = await readFile(
			join(DIST_DIR, "quickstart/index.html"),
			"utf-8",
		);
		expect(html).toContain(
			'<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"',
		);
		expect(html).toContain('<meta name="color-scheme" content="dark light"');
		expect(html).toContain(
			'<meta name="theme-color" content="#07090f" media="(prefers-color-scheme: dark)"',
		);
		expect(html).toContain(
			'<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)"',
		);
		expect(html).toContain(
			'<meta name="apple-mobile-web-app-title" content="Refract"',
		);
		expect(html).toContain('closedby="any"');
	});

	it("ships modern CSS for view transitions, touch, motion and transparency", async () => {
		const files = await findFiles(join(DIST_DIR, "_astro"), ".css");
		const css = (
			await Promise.all(files.map((file) => readFile(file, "utf-8")))
		).join("\n");
		expect(css).toContain("@view-transition");
		expect(css).toMatch(/prefers-reduced-motion/);
		expect(css).toMatch(/prefers-reduced-transparency/);
		expect(css).toMatch(/pointer:\s*coarse/);
		expect(css).toMatch(/safe-area-inset/);
		expect(css).toMatch(/text-wrap/);
	});

	it("serves the screenshot as AVIF and WebP with PNG fallback", async () => {
		const html = await readFile(
			join(DIST_DIR, "visualizer/index.html"),
			"utf-8",
		);
		expect(html).toContain("/refract/assets/refract-ui-screenshot.avif");
		expect(html).toContain("/refract/assets/refract-ui-screenshot.webp");
		expect(html).toContain('loading="lazy"');
		for (const file of [
			"refract-ui-screenshot.avif",
			"refract-ui-screenshot.webp",
			"refract-ui-screenshot.png",
		]) {
			expect(existsSync(join(DIST_DIR, "assets", file)), file).toBe(true);
		}
	});
});
