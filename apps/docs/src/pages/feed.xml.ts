// RSS feed for CHANGELOG.md releases.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
	SITE_DESCRIPTION,
	SITE_NAME,
	SITE_URL,
	SOURCE_REPOSITORY,
} from "../../site.mjs";

const escapeXml = (text: string) =>
	text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&apos;");

function readChangelog(): string {
	const candidates = [
		resolve(process.cwd(), "CHANGELOG.md"),
		resolve(process.cwd(), "../../CHANGELOG.md"),
	];
	const path = candidates.find((candidate) => existsSync(candidate));
	if (!path) throw new Error("CHANGELOG.md not found");
	return readFileSync(path, "utf-8");
}

export function GET() {
	const markdown = readChangelog();
	const matches = Array.from(
		markdown.matchAll(/^## (\d+\.\d+\.\d+) \((\d{4}-\d{2}-\d{2})\)$/gm),
	);
	const items = matches.map((match, index) => {
		const version = match[1];
		const date = match[2];
		const start = (match.index ?? 0) + match[0].length;
		const end = matches[index + 1]?.index ?? markdown.length;
		const body = markdown
			.slice(start, end)
			.trim()
			.replace(/^### /gm, "")
			.replace(/\*\*/g, "");
		const link = `${SOURCE_REPOSITORY}/releases/tag/v${version}`;
		return [
			"    <item>",
			`      <title>${escapeXml(`${SITE_NAME} ${version}`)}</title>`,
			`      <link>${escapeXml(link)}</link>`,
			`      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
			`      <pubDate>${new Date(`${date}T00:00:00Z`).toUTCString()}</pubDate>`,
			`      <description>${escapeXml(body)}</description>`,
			"    </item>",
		].join("\n");
	});
	const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>${escapeXml(`${SITE_NAME} changelog`)}</title>
    <link>${escapeXml(SITE_URL)}</link>
    <description>${escapeXml(SITE_DESCRIPTION)}</description>
    <language>en</language>
${items.join("\n")}
  </channel>
</rss>
`;
	return new Response(xml, {
		headers: { "Content-Type": "application/rss+xml; charset=utf-8" },
	});
}
