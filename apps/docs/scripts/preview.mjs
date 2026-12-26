// Foreground static server for Playwright and Lighthouse: serves dist/ under
// the site's /refract/ base path. Astro's own preview daemonizes, which
// Playwright's webServer cannot keep track of.
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const dist = resolve(fileURLToPath(new URL("../dist/", import.meta.url)));
const port = Number(process.env.PORT ?? 4321);
const host = process.env.HOST ?? "127.0.0.1";
const base = "/refract/";

Bun.serve({
	port,
	hostname: host,
	async fetch(request) {
		const url = new URL(request.url);
		if (!url.pathname.startsWith(base)) {
			return new Response("Not found", { status: 404 });
		}
		let path = decodeURIComponent(url.pathname.slice(base.length));
		if (path === "" || path.endsWith("/")) path += "index.html";
		const file = Bun.file(join(dist, path));
		if (await file.exists()) return new Response(file);
		return new Response("Not found", { status: 404 });
	},
});
console.log(`Ready: serving ${dist} at http://${host}:${port}${base}`);
