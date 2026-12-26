// Bundle budgets for the viewer: a small regression gate on what ships.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { DIST_DIR, findFiles } from "./site";

const viewerDist = join(DIST_DIR, "viewer");

describe("viewer bundle budget", () => {
	it("keeps the gzipped JavaScript and CSS within budget", async () => {
		const js = await findFiles(join(viewerDist, "assets"), ".js");
		const css = await findFiles(join(viewerDist, "assets"), ".css");
		expect(js.length).toBeGreaterThan(0);
		expect(css.length).toBeGreaterThan(0);
		const jsBytes = await Promise.all(
			js.map(async (file) => gzipSync(await readFile(file)).length),
		);
		const cssBytes = await Promise.all(
			css.map(async (file) => gzipSync(await readFile(file)).length),
		);
		const totalJs = jsBytes.reduce((sum, bytes) => sum + bytes, 0);
		const totalCss = cssBytes.reduce((sum, bytes) => sum + bytes, 0);
		expect(totalJs, `viewer JS gzip ${totalJs} bytes`).toBeLessThan(20 * 1024);
		expect(totalCss, `viewer CSS gzip ${totalCss} bytes`).toBeLessThan(
			10 * 1024,
		);
	});
});
