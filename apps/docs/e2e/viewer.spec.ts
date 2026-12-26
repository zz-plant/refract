import { expect, test } from "@playwright/test";

test("viewer loads sample events, searches, and opens the help panel", async ({
	page,
}) => {
	await page.goto("/refract/viewer/?src=../pluto-events.ndjson");
	const items = page.locator(".timeline-item");
	await expect(items.first()).toBeVisible();
	const initialCount = await items.count();
	expect(initialCount).toBeGreaterThan(0);

	await page.locator("#event-search").fill("zzzz-not-found");
	await expect(page.locator("#panel-timeline")).toContainText(
		"No events match the current filter.",
	);
	await page.locator("#event-search").fill("Pluto");
	await expect(items.first()).toBeVisible();

	await page.locator("#help-open").click();
	const help = page.locator("#shortcut-help");
	await expect(help).toBeVisible();
	await expect(help).toContainText("How to read this");
	await expect(help.locator('a[data-doc-link="events/"]')).toHaveAttribute(
		"href",
		/\/refract\/events\/$/,
	);
});

test("viewer keyboard navigation selects the next event", async ({
	page,
	browserName,
}) => {
	test.skip(browserName === "webkit", "keyboard shortcut is desktop-only");
	await page.goto("/refract/viewer/?src=../pluto-events.ndjson");
	await expect(page.locator(".timeline-item").first()).toBeVisible();
	const before = await page.locator(".timeline-item.selected").textContent();
	await page.keyboard.press("j");
	await expect
		.poll(async () => page.locator(".timeline-item.selected").textContent())
		.not.toBe(before);
});
