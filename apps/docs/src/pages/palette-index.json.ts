// The command palette's static index: actions, CLI commands, MCP tools, event
// types and pages. Built once so the palette opens with a single request.
import { getCollection } from "astro:content";
import { buildReference } from "../../reference.mjs";
import { BASE, CORE_GUIDES, PLUTO_VIEWER_LINK } from "../../site.mjs";

type PaletteKind = "action" | "command" | "mcp" | "event" | "page";

interface PaletteItem {
	kind: PaletteKind;
	title: string;
	subtitle?: string;
	href?: string;
	keywords?: string;
	copy?: string;
}

const MCP_CONFIG = JSON.stringify(
	{
		mcpServers: {
			refract: {
				command: "npx",
				args: ["-y", "@refract-org/cli", "mcp"],
			},
		},
	},
	null,
	2,
);

function headingsOf(body: string): string {
	return Array.from(body.matchAll(/^#{2,3} (.+)$/gm), ([, heading]) =>
		heading.replace(/[`*[\]]/g, ""),
	).join(" ");
}

export async function GET() {
	const docs = await getCollection("docs");
	const guides = await getCollection("guides");
	const byId = new Map(docs.map((entry) => [entry.id, entry]));
	const reference = buildReference({
		cli: byId.get("cli")?.body ?? "",
		events: byId.get("events")?.body ?? "",
		mcp: byId.get("mcp")?.body ?? "",
	});

	const actions: PaletteItem[] = [
		{
			kind: "action",
			title: "Copy MCP server config",
			subtitle: "Claude Code, Cursor, VS Code, Claude Desktop",
			copy: MCP_CONFIG,
		},
		{
			kind: "action",
			title: "Open the viewer on Pluto events",
			subtitle: "Browser-only, no install",
			href: `${BASE}${PLUTO_VIEWER_LINK}`,
		},
		{
			kind: "action",
			title: "Agents guide",
			subtitle: "Agent-readable docs and copyable prompts",
			href: `${BASE}agents/`,
		},
		{
			kind: "action",
			title: "llms.txt",
			subtitle: "Page index for agents",
			href: `${BASE}llms.txt`,
		},
		{
			kind: "action",
			title: "llms-full.txt",
			subtitle: "Every page as Markdown",
			href: `${BASE}llms-full.txt`,
		},
	];

	const commands: PaletteItem[] = reference
		.filter((node) => node.kind === "cli")
		.map((node) => ({
			kind: "command",
			title: node.title,
			subtitle: node.summary,
			href: `${BASE}${node.path}/`,
			keywords: "cli command",
		}));

	const mcpTools: PaletteItem[] = reference
		.filter((node) => node.kind === "mcp")
		.map((node) => ({
			kind: "mcp",
			title: node.slug,
			subtitle: "MCP tool",
			href: `${BASE}${node.path}/`,
			keywords: "mcp agent tool",
		}));

	const events: PaletteItem[] = reference
		.filter((node) => node.kind === "event")
		.map((node) => ({
			kind: "event",
			title: node.slug,
			subtitle: node.summary,
			href: `${BASE}${node.path}/`,
			keywords: "event type",
		}));

	const pages: PaletteItem[] = docs.map((entry) => ({
		kind: "page",
		title: entry.data.title,
		subtitle: entry.data.description ?? "",
		href: entry.id === "index" ? BASE : `${BASE}${entry.id}/`,
		keywords: headingsOf(entry.body ?? ""),
	}));

	const guideItems: PaletteItem[] = guides.map((entry) => {
		const h1 = entry.body?.match(/^# (.+)$/m);
		const source = CORE_GUIDES[entry.id as keyof typeof CORE_GUIDES];
		return {
			kind: "page",
			title: h1?.[1].trim() ?? entry.id,
			subtitle: "Guide",
			href: `${BASE}${entry.id}/`,
			keywords: source ?? "",
		};
	});

	return new Response(
		JSON.stringify({
			items: [
				...actions,
				...commands,
				...mcpTools,
				...events,
				...pages,
				...guideItems,
			],
		}),
		{ headers: { "Content-Type": "application/json; charset=utf-8" } },
	);
}
