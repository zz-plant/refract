import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

interface SavedRevision {
	revId: number;
	timestamp: string;
	comment: string;
	content: string;
	size: number;
}
// Real revisions of the Pluto article, captured for the repository's examples.
const [{ revisions }] = JSON.parse(
	readFileSync(
		new URL("../../../docs/examples/pluto-revisions.json", import.meta.url),
		"utf-8",
	),
) as Array<{ revisions: SavedRevision[] }>;

/** Answers for Wikipedia, and collects what it was asked. */
async function fakeWikipedia(page: Page): Promise<URL[]> {
	const asked: URL[] = [];
	await page.route("https://*.wikipedia.org/**", async (route) => {
		const url = new URL(route.request().url());
		asked.push(url);
		const title = url.searchParams.get("titles");
		await route.fulfill({
			headers: { "access-control-allow-origin": "*" },
			json: {
				query: {
					pages: [
						title === "Pluto"
							? {
									pageid: 44469,
									title,
									revisions: revisions.map((r, i) => ({
										revid: r.revId,
										timestamp: r.timestamp,
										comment: r.comment,
										size: r.size,
										slots: {
											main: {
												content:
													i === revisions.length - 1
														? `${r.content}\n\nSomeone typed &lt;img src=x&gt; and <img src=x onerror="document.title='run'"> into the page today.`
														: r.content,
											},
										},
									})),
								}
							: { title, missing: true },
					],
				},
			},
		});
	});
	return asked;
}

test("a title shows what its latest edits changed", async ({ page }) => {
	const asked = await fakeWikipedia(page);
	await page.goto("/refract/try/");
	await page.getByLabel("Page title or address").fill("Pluto");
	await page.getByRole("button", { name: "See the changes" }).click();

	await expect(page.locator("[data-try-status]")).toContainText("newest first");
	const result = page.locator("[data-try-result]");
	await expect(result.locator("ins, del").first()).toBeVisible();
	await expect(result.getByRole("link").first()).toHaveAttribute(
		"href",
		/^https:\/\/en\.wikipedia\.org\/w\/index\.php\?diff=\d+&oldid=\d+$/,
	);
	await expect(result).toContainText("CC BY-SA 4.0");
	expect(asked).toHaveLength(1);
	// What editors typed is shown as text, never run.
	await expect(result).toContainText("Someone typed");
	await expect(result.locator("img")).toHaveCount(0);
	await expect(page).toHaveTitle(/Try Refract/);

	const { violations } = await new AxeBuilder({ page })
		.withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
		.analyze();
	const serious = violations.filter(
		({ impact }) => impact === "serious" || impact === "critical",
	);
	expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);

	// The address now names the same revisions, for someone else to open.
	const first = Math.min(...revisions.map((r) => r.revId));
	const last = Math.max(...revisions.map((r) => r.revId));
	await expect(page).toHaveURL(
		new RegExp(`#wiki=en&title=Pluto&from=${first}&to=${last}$`),
	);
	await page.reload();
	await expect(page.locator("[data-try-status]")).toContainText("newest first");
	expect(asked[1].searchParams.get("rvstartid")).toBe(String(last));

	const download = page.waitForEvent("download");
	await page.getByRole("button", { name: "Save the events" }).click();
	expect((await download).suggestedFilename()).toBe(
		`Pluto-${first}-${last}.ndjson`,
	);
});

test("a changed word keeps the space before it, and a mark gains none", async ({
	page,
}) => {
	const versions = [
		"The library is open until six every weekday of the year. Books can be borrowed.",
		"The library is open until eight, every weekday of the year. Books can be borrowed.",
	];
	await page.route("https://*.wikipedia.org/**", (route) =>
		route.fulfill({
			headers: { "access-control-allow-origin": "*" },
			json: {
				query: {
					pages: [
						{
							pageid: 1,
							title: "Library",
							revisions: versions.map((content, i) => ({
								revid: i + 1,
								timestamp: `2026-01-0${i + 1}T00:00:00Z`,
								comment: "",
								size: content.length,
								slots: { main: { content } },
							})),
						},
					],
				},
			},
		}),
	);
	await page.goto("/refract/try/");
	await page.getByLabel("Page title or address").fill("Library");
	await page.getByRole("button", { name: "See the changes" }).click();
	await expect(page.locator("[data-try-result] blockquote").first()).toHaveText(
		"The library is open until six eight, every weekday of the year",
	);
});

test("a page that isn't there, and a site that isn't Wikipedia", async ({
	page,
}) => {
	const asked = await fakeWikipedia(page);
	await page.goto("/refract/try/");
	const title = page.getByLabel("Page title or address");
	await title.fill("Plutoo");
	await title.press("Enter");
	await expect(page.locator("[data-try-status]")).toContainText(
		"There's no page called",
	);
	await title.fill("https://example.org/wiki/Pluto");
	await title.press("Enter");
	await expect(page.locator("[data-try-status]")).toContainText(
		"isn't a Wikipedia page's title or address",
	);
	expect(asked).toHaveLength(1);
});
