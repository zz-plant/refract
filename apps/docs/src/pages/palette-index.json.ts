// The command palette's static index: actions, CLI commands, MCP tools, event
// types and pages. Built once so the palette opens with a single request.
import { getCollection } from "astro:content";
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

function firstProseAfter(body: string, heading: string): string {
	const at = body.indexOf(heading);
	if (at === -1) return "";
	for (const line of body.slice(at + heading.length).split("\n")) {
		const text = line.trim();
		if (!text || text.startsWith("```") || text.startsWith("|")) continue;
		return text.replace(/`/g, "").replace(/\*\*/g, "");
	}
	return "";
}

function headingsOf(body: string): string {
	return Array.from(body.matchAll(/^#{2,3} (.+)$/gm), ([, heading]) =>
		heading.replace(/[`*[\]]/g, ""),
	).join(" ");
}

export async function GET() {
	const docs = await getCollection("docs");
	const guides = await getCollection("guides");
	const byId = new Map(docs.map((entry) => [entry.id, entry]));
	const cliBody = byId.get("cli")?.body ?? "";
	const eventsBody = byId.get("events")?.body ?? "";
	const mcpBody = byId.get("mcp")?.body ?? "";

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

	const commands: PaletteItem[] = Array.from(
		cliBody.matchAll(/^## `refract ([^`\s]+)`$/gm),
		([, command]) => ({
			kind: "command" as const,
			title: `refract ${command}`,
			subtitle: firstProseAfter(cliBody, `## \`refract ${command}\``),
			href: `${BASE}cli/#refract-${command}`,
			keywords: "cli command",
		}),
	);

	const mcpTools: PaletteItem[] = Array.from(
		mcpBody.matchAll(/^### `([a-z_]+)`$/gm),
		([, tool]) => ({
			kind: "mcp" as const,
			title: tool,
			subtitle: "MCP tool",
			href: `${BASE}mcp/#${tool}`,
			keywords: "mcp agent tool",
		}),
	);

	const events: PaletteItem[] = Array.from(
		eventsBody.matchAll(/^\| `([a-z][a-z0-9_]+)` \| ([^|]+) \|/gm),
		([, type, description]) => ({
			kind: "event" as const,
			title: type,
			subtitle: description.trim().replace(/`/g, ""),
			href: `${BASE}events/`,
			keywords: "event type",
		}),
	);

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
