// The build publishes the browser-only viewer from apps/ui at viewer/.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BASE, PLUTO_VIEWER_LINK, SITE_URL } from "../site.mjs";
import { VIEWER_DIR } from "../viewer.mjs";
import { DIST_DIR, findFiles } from "./site";

const VIEWER_BASE = `${BASE}${VIEWER_DIR}/`;
const viewerDist = join(DIST_DIR, VIEWER_DIR);

describe("Viewer", () => {
	it("is built into the site at viewer/", () => {
		expect(existsSync(join(viewerDist, "index.html"))).toBe(true);
		expect(existsSync(join(viewerDist, "sample-data.jsonl"))).toBe(true);
	});

	it("references only its own files, under its published base", async () => {
		const html = await readFile(join(viewerDist, "index.html"), "utf-8");
		const refs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)]
			.map(([, ref]) => ref)
			.filter((ref) => !ref.startsWith("#"));
		expect(refs.some((ref) => ref.endsWith(".js"))).toBe(true);
		for (const ref of refs) {
			if (ref.startsWith("../")) {
				expect(
					existsSync(join(DIST_DIR, ref.slice(3), "index.html")),
					ref,
				).toBe(true);
				continue;
			}
			expect(ref.startsWith(VIEWER_BASE), ref).toBe(true);
			expect(
				existsSync(join(viewerDist, ref.slice(VIEWER_BASE.length))),
				ref,
			).toBe(true);
		}
	});

	// Uploaded files are parsed in the tab; the only request the script makes
	// is for the sample data published beside it.
	it("fetches nothing but its own sample data", async () => {
		const scripts = await findFiles(join(viewerDist, "assets"), ".js");
		const code = (
			await Promise.all(scripts.map((file) => readFile(file, "utf-8")))
		).join("\n");
		expect(code).toContain(`${VIEWER_BASE}sample-data.jsonl`);
		expect(code).not.toMatch(/XMLHttpRequest|sendBeacon|WebSocket/);
		expect(code.match(/\bfetch\(/g)).toHaveLength(1);
	});

	// The home page's first action opens the viewer on real captured events, so
	// the link must reach a published copy of them.
	it("opens from the home page on the published Pluto events", async () => {
		const home = await readFile(join(DIST_DIR, "index.html"), "utf-8");
		expect(home).toContain(`href="${PLUTO_VIEWER_LINK}"`);
		const viewerUrl = new URL(PLUTO_VIEWER_LINK, SITE_URL);
		const src = viewerUrl.searchParams.get("src") ?? "";
		const eventsUrl = new URL(src, viewerUrl);
		expect(eventsUrl.pathname.startsWith(BASE)).toBe(true);
		const published = join(DIST_DIR, eventsUrl.pathname.slice(BASE.length));
		expect(existsSync(published), published).toBe(true);
		const lines = (await readFile(published, "utf-8")).trim().split("\n");
		expect(lines.length).toBeGreaterThan(0);
		for (const line of lines) {
			expect(JSON.parse(line)).toHaveProperty("eventType");
		}
	});
});

describe("Viewer iPhone support", () => {
	it("declares standalone web-app metadata and safe-area viewport", async () => {
		const html = await readFile(join(viewerDist, "index.html"), "utf-8");
		expect(html).toContain(
			'content="width=device-width, initial-scale=1.0, viewport-fit=cover"',
		);
		expect(html).toContain('name="apple-mobile-web-app-capable" content="yes"');
		expect(html).toContain(
			'name="apple-mobile-web-app-status-bar-style" content="black-translucent"',
		);
		expect(html).toContain('closedby="any"');
		expect(html).toContain('id="event-search"');
		expect(html).toContain('id="help-open"');
		expect(html).toContain("How to read this");
		const manifest = JSON.parse(
			await readFile(join(viewerDist, "site.webmanifest"), "utf-8"),
		) as { display: string; scope: string };
		expect(manifest.display).toBe("standalone");
		expect(manifest.scope).toBe("./");
	});

	it("ships touch, safe-area, motion and transparency CSS", async () => {
		const files = await findFiles(join(viewerDist, "assets"), ".css");
		const css = (
			await Promise.all(files.map((file) => readFile(file, "utf-8")))
		).join("\n");
		expect(css).toMatch(/safe-area-inset/);
		expect(css).toMatch(/pointer:\s*coarse/);
		expect(css).toMatch(/prefers-reduced-motion/);
		expect(css).toMatch(/prefers-reduced-transparency/);
		expect(css).toContain("100dvh");
	});
});
