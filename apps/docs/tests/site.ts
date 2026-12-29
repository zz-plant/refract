// Where the tests find the sources and the built site, and which pages the
// build should have produced from them.
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { buildReference } from "../reference.mjs";
import { CORE_GUIDES } from "../site.mjs";

export const ROOT_DIR = resolve(import.meta.dirname, "..");
export const DOCS_DIR = join(ROOT_DIR, "src/content/docs");
export const PUBLIC_DIR = join(ROOT_DIR, "public");
export const DIST_DIR = join(ROOT_DIR, "dist");
export const REPO_DIR = resolve(ROOT_DIR, "../..");

export async function findFiles(dir: string, ext: string): Promise<string[]> {
	const entries = await readdir(dir, { withFileTypes: true });
	const files: string[] = [];
	for (const entry of entries) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) files.push(...(await findFiles(path, ext)));
		else if (entry.name.endsWith(ext)) files.push(path);
	}
	return files;
}

export const findMarkdownFiles = (dir = DOCS_DIR) => findFiles(dir, ".md");

export function slugForDoc(filePath: string): string {
	return filePath
		.slice(DOCS_DIR.length + 1)
		.replaceAll("\\", "/")
		.replace(/\.md$/, "");
}

export function renderedPathForSlug(slug: string): string {
	return slug === "index"
		? join(DIST_DIR, "index.html")
		: join(DIST_DIR, slug, "index.html");
}

// Pages built from data rather than Markdown: in the sitemap, not in llms-full.txt.
export const DATA_PAGES = ["this-week", "try"];

// The per-concept reference pages built from the reference Markdown.
export async function referenceSlugs(): Promise<string[]> {
	const read = (name: string) => readFile(join(DOCS_DIR, name), "utf-8");
	const nodes = buildReference({
		cli: await read("cli.md"),
		events: await read("events.md"),
		mcp: await read("mcp.md"),
	});
	return nodes.map((node) => node.path);
}

// Every page the site publishes from Markdown: one per docs source, the core
// guides, and the per-concept reference pages.
export async function pageSlugs(): Promise<string[]> {
	const docs = (await findMarkdownFiles()).map(slugForDoc);
	return [
		...docs,
		...Object.keys(CORE_GUIDES),
		...(await referenceSlugs()),
	].sort();
}
