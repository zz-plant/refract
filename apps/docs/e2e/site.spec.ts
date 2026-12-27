import { expect, test } from "@playwright/test";

test("home page and command palette reach a concept page", async ({ page }) => {
	await page.goto("/refract/");
	await expect(page.locator("h1")).toContainText(
		"git log for public knowledge",
	);
	await page.locator("button[data-open-modal]").click();
	await expect(page.locator("#command-palette")).toBeVisible();
	const input = page.locator("#command-palette-input");
	await input.fill("refract claim");
	const item = page
		.locator(".cmd-item")
		.filter({ hasText: "refract claim" })
		.first();
	await expect(item).toBeVisible();
	await item.click();
	await expect(page).toHaveURL(/\/refract\/cli\/claim\/$/);
	await expect(page.locator("h1")).toContainText("refract claim");
});

test("code blocks offer Copy prompt and agent links work", async ({ page }) => {
	await page.goto("/refract/quickstart/");
	await expect(page.locator(".copy-prompt-btn").first()).toBeAttached();
	const footer = page.locator(".agent-footer");
	await expect(footer).toContainText("For agents");
	await expect(footer.locator('a[href="/refract/agents/"]')).toBeVisible();
	await expect(footer.locator('a[href="/refract/llms.txt"]')).toBeVisible();
});

test("concept pages and the agents guide render", async ({ page }) => {
	for (const [path, heading] of [
		["/refract/agents/", "Use Refract from an agent"],
		["/refract/events/sentence_modified/", "sentence_modified"],
		["/refract/cli/claim/", "refract claim"],
		["/refract/mcp/tools/claim/", "MCP tool: claim"],
	]) {
		await page.goto(path);
		await expect(page.locator("h1")).toContainText(heading);
	}
});

test("hero revision scrubber updates the sentence and diff link", async ({
	page,
}) => {
	await page.goto("/refract/");
	const first = page.locator('[data-hero-point][data-time="13:39 UTC"]');
	await first.click();
	await expect(first).toHaveAttribute("aria-pressed", "true");
	await expect(page.locator("[data-hero-sentence]")).toContainText(
		"ninth and smallest",
	);
	await expect(page.locator("[data-hero-time]")).toHaveText("13:39 UTC");
	await expect(page.locator("[data-hero-link]")).toHaveAttribute(
		"href",
		/oldid=71593043/,
	);
	await first.press("ArrowRight");
	await expect(
		page.locator('[data-hero-point][data-time="13:41 UTC"]'),
	).toHaveAttribute("aria-pressed", "true");
	await expect(page.locator("[data-hero-sentence]")).toContainText(
		"was until recently considered",
	);
});
