import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { DIST_DIR } from "./site";

// Built from tests/fixtures/weekly-changes.json (see tests/build.ts).
describe("this week's changes page", () => {
	let html = "";
	const text = () =>
		html
			.replace(/<[^>]+>/g, " ")
			.replace(/&#39;/g, "'")
			.replace(/\s+/g, " ");

	beforeAll(async () => {
		html = await readFile(join(DIST_DIR, "this-week/index.html"), "utf-8");
	});

	it("marks the old and new words of a rewording", () => {
		expect(html).toMatch(
			/The bridge carries about <del>four<\/del> <ins>six<\/ins> thousand vehicles a day\./,
		);
	});

	it("escapes quoted text", () => {
		expect(html).toContain("&lt;b&gt;every&lt;/b&gt;");
	});

	it("gives the counts that go with the quotes", () => {
		expect(text()).toContain(
			"14 edits (3 undone soon after, 1 partly hidden by administrators)",
		);
		expect(text()).toContain("2 more sentences added or reworded");
		expect(text()).toContain("1 sentence taken out");
		expect(text()).toContain("2 sources added, from news.example and others");
	});

	it("credits and licenses each page it quotes", () => {
		expect(html).toContain("title=Rivergate&amp;action=history");
		expect(html).toContain("https://creativecommons.org/licenses/by-sa/4.0/");
	});

	it("says why old wording is missing on a page about a living person", () => {
		expect(text()).toContain(
			"This page is about a living person, so only the current wording is quoted.",
		);
	});

	it("lists quiet and unread pages", () => {
		expect(text()).toMatch(/Rivergate Library ?: 0 edits/);
		expect(text()).toContain(
			"Couldn't be read at the last refresh: Rivergate Bridge.",
		);
	});

	it("keeps the quotes out of the site's search and llms-full.txt", async () => {
		expect(html).not.toContain("data-pagefind-body");
		const full = await readFile(join(DIST_DIR, "llms-full.txt"), "utf-8");
		expect(full).not.toContain("thousand vehicles");
	});
});
