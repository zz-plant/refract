// llms.txt (https://llmstxt.org/): the pages an agent needs, by section, plus
// one entry per event type, CLI command and MCP tool.
import { llmsIndex } from "../../llms.mjs";
import { sitePages } from "../llms";

export async function GET() {
	const pages = await sitePages();
	const titles = new Map(pages.map(({ slug, title }) => [slug, title]));
	const reference = (prefix: string) =>
		pages
			.filter((page) => page.slug.startsWith(prefix))
			.map((page) => ({ page: page.slug }));
	return new Response(
		llmsIndex(titles, [
			{ heading: "Event types", entries: reference("events/") },
			{ heading: "CLI commands", entries: reference("cli/") },
			{ heading: "MCP tools", entries: reference("mcp/tools/") },
		]),
		{ headers: { "Content-Type": "text/plain; charset=utf-8" } },
	);
}
