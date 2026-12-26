import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

for (const path of [
	"/refract/",
	"/refract/quickstart/",
	"/refract/agents/",
	"/refract/cli/claim/",
]) {
	test(`no serious accessibility violations: ${path}`, async ({ page }) => {
		await page.goto(path);
		const results = await new AxeBuilder({ page })
			.withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
			.analyze();
		const serious = results.violations.filter(
			(violation) =>
				violation.impact === "serious" || violation.impact === "critical",
		);
		expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
	});
}

test("no serious accessibility violations: viewer", async ({ page }) => {
	await page.goto("/refract/viewer/?src=../pluto-events.ndjson");
	await expect(page.locator(".timeline-item").first()).toBeVisible();
	const results = await new AxeBuilder({ page })
		.withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
		.analyze();
	const serious = results.violations.filter(
		(violation) =>
			violation.impact === "serious" || violation.impact === "critical",
	);
	expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
});
