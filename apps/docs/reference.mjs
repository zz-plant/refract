// Per-concept reference pages built from the Markdown reference pages: one
// stable URL for each event type, CLI command and MCP tool. The palette index,
// the content collection, llms.txt and the tests all read the same nodes.
import { truncateAtWord } from "./links.mjs";

const DESCRIPTION_LENGTH = 155;

/** Plain text for descriptions: no Markdown markup, collapsed whitespace. */
export function plainText(markdown) {
	return markdown
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
		.replace(/`([^`]+)`/g, "$1")
		.replace(/\*\*([^*]+)\*\*/g, "$1")
		.replace(/\*([^*]+)\*/g, "$1")
		.replace(/[`*]/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

function firstParagraph(markdown) {
	for (const block of markdown.split(/\n\s*\n/)) {
		const text = block.trim();
		if (!text) continue;
		if (/^(#|```|~~~|\||[-*+]\s|\d+\.\s|>|<)/.test(text)) continue;
		return text.replace(/\n/g, " ");
	}
	return "";
}

function descriptionOf(text) {
	return truncateAtWord(plainText(text), DESCRIPTION_LENGTH);
}

/** A Markdown heading as GitHub/Starlight slug it. */
export function headingSlug(text) {
	return plainText(text)
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s-]/gu, "")
		.trim()
		.replace(/\s+/g, "-");
}

function sectionAfter(markdown, heading, endPattern) {
	const lines = markdown.split("\n");
	const start = lines.findIndex((line) => line.trim() === heading);
	if (start === -1) return "";
	const body = [];
	for (const line of lines.slice(start + 1)) {
		if (endPattern.test(line)) break;
		body.push(line);
	}
	return body.join("\n").trim();
}

function stripReferenceLink(markdown, source) {
	return (
		markdown
			.replace(/^Reference page: \[[^\]]+\]\([^)]+\)\.\s*$/gm, "")
			// Anchors in the extracted section point at headings on the full reference page.
			.replace(/\]\(#([^)]+)\)/g, `](${source}#$1)`)
			.replace(/\n{3,}/g, "\n\n")
			.trim()
	);
}

function cliNodes(cliMarkdown) {
	const nodes = [];
	for (const match of cliMarkdown.matchAll(/^## `refract ([^`\s]+)`$/gm)) {
		const command = match[1];
		const body = stripReferenceLink(
			sectionAfter(cliMarkdown, `## \`refract ${command}\``, /^## /),
			"cli.md",
		);
		const title = `refract ${command}`;
		nodes.push({
			kind: "cli",
			slug: command,
			path: `cli/${command}`,
			title,
			description: descriptionOf(firstParagraph(body) || title),
			summary: plainText(firstParagraph(body) || title),
			markdown: body,
			source: "cli.md",
			parent: { title: "CLI command reference", path: "cli/" },
		});
	}
	return nodes;
}

function eventNodes(eventsMarkdown) {
	const nodes = [];
	let section = "";
	let sectionId = "";
	for (const line of eventsMarkdown.split("\n")) {
		const heading = /^## (.+)$/.exec(line);
		if (heading) {
			section = heading[1].trim();
			sectionId = headingSlug(section);
			continue;
		}
		const row =
			/^\|\s*(?:\[`([a-z][a-z0-9_]+)`\]\([^)]*\)|`([a-z][a-z0-9_]+)`)\s*\|\s*([^|]+?)\s*\|(?:\s*([^|]+?)\s*\|)?$/.exec(
				line,
			);
		if (!row) continue;
		const type = row[1] ?? row[2];
		const trigger = row[3].trim();
		const example = row[4]?.trim();
		const lead = `${type} is a Refract event type. Trigger: ${trigger}`;
		const body = [
			lead,
			example ? `Example: ${example}` : "",
			`This event belongs to [${section}](events.md#${sectionId}) in the [event taxonomy](events.md). Every event carries the fields in the [event schema](schema.md); see the [temporal model](temporal-model.md) for how events form timelines.`,
		]
			.filter(Boolean)
			.join("\n\n");
		nodes.push({
			kind: "event",
			slug: type,
			path: `events/${type}`,
			title: type,
			description: descriptionOf(lead),
			summary: plainText(trigger),
			markdown: body,
			source: "events.md",
			parent: { title: "Event taxonomy", path: "events/" },
		});
	}
	return nodes;
}

function mcpNodes(mcpMarkdown) {
	const nodes = [];
	for (const match of mcpMarkdown.matchAll(/^### `([a-z_]+)`$/gm)) {
		const tool = match[1];
		const body = stripReferenceLink(
			sectionAfter(mcpMarkdown, `### \`${tool}\``, /^#{1,3} /),
			"mcp.md",
		);
		const title = `MCP tool: ${tool}`;
		nodes.push({
			kind: "mcp",
			slug: tool,
			path: `mcp/tools/${tool}`,
			title,
			description: descriptionOf(firstParagraph(body) || title),
			summary: plainText(firstParagraph(body) || title),
			markdown: body,
			source: "mcp.md",
			parent: { title: "MCP server", path: "mcp/" },
		});
	}
	return nodes;
}

/** Every per-concept reference page from the reference Markdown sources. */
export function buildReference({ cli, events, mcp }) {
	return [...eventNodes(events), ...cliNodes(cli), ...mcpNodes(mcp)];
}

/** The paths the site publishes per-concept pages at. */
export function referencePaths(nodes) {
	return nodes.map((node) => node.path);
}
