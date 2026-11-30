import { afterEach, describe, expect, it, vi } from "vitest";
import {
	applyEmbedLayout,
	buildEmbedSnippet,
	buildEmbedUrl,
	buildFullViewerUrl,
	EmbedSnippetControl,
	notifyEmbedHeight,
	parseEmbedOptions,
} from "../src/export/EmbedController.js";

function setupDashboardDom(): void {
	document.documentElement.removeAttribute("data-theme");
	document.body.className = "";
	document.body.innerHTML = `
		<div id="app">
			<header id="app-header"></header>
			<div id="toolbar"></div>
			<div id="dashboard">
				<div id="panel-timeline" class="panel"></div>
				<div id="dashboard-side">
					<div id="panel-diff" class="panel"></div>
					<div id="panel-citations" class="panel"></div>
					<div id="panel-certainty" class="panel"></div>
				</div>
			</div>
			<div id="dashboard-row2">
				<div id="panel-disputes" class="panel">
					<div data-dispute-section="reverts"></div>
					<div data-dispute-section="velocity"></div>
					<div data-dispute-section="talk"></div>
				</div>
				<div id="panel-wording" class="panel"></div>
				<div id="panel-source" class="panel"></div>
				<div id="panel-schema" class="panel"></div>
			</div>
		</div>
	`;
}

describe("EmbedController", () => {
	afterEach(() => {
		document.body.innerHTML = "";
		document.body.className = "";
		document.documentElement.removeAttribute("data-theme");
		vi.restoreAllMocks();
	});

	it("parses embed, panel, event, and theme parameters", () => {
		expect(
			parseEmbedOptions("?embed=1&panel=velocity&theme=light&event=abc123"),
		).toEqual({
			embed: true,
			panel: "velocity",
			theme: "light",
			eventId: "abc123",
		});

		expect(parseEmbedOptions("?embed=true&panel=invalid&theme=neon")).toEqual({
			embed: true,
		});

		expect(parseEmbedOptions("")).toEqual({ embed: false });
	});

	it("builds shareable embed URLs and iframe snippets preserving ?src= and ?markers=", () => {
		const href =
			"https://zz-plant.github.io/refract/viewer/?src=https%3A%2F%2Fexample.org%2Fgaza.json&markers=https%3A%2F%2Fexample.org%2Fmarkers.json";

		const embedUrl = buildEmbedUrl(href, {
			panel: "diff",
			theme: "light",
			eventId: "ev_999",
		});
		const parsed = new URL(embedUrl);
		expect(parsed.searchParams.get("src")).toBe(
			"https://example.org/gaza.json",
		);
		expect(parsed.searchParams.get("markers")).toBe(
			"https://example.org/markers.json",
		);
		expect(parsed.searchParams.get("embed")).toBe("1");
		expect(parsed.searchParams.get("panel")).toBe("diff");
		expect(parsed.searchParams.get("event")).toBe("ev_999");
		expect(parsed.searchParams.get("theme")).toBe("light");

		const snippet = buildEmbedSnippet(href, {
			panel: "velocity",
			theme: "light",
		});
		expect(snippet).toContain("<iframe ");
		expect(snippet).toContain("panel=velocity");
		expect(snippet).toContain("theme=light");
		expect(snippet).toContain('height="320"');
	});

	it("strips embed and panel params when building full-viewer URL", () => {
		const full = buildFullViewerUrl(
			"https://zz-plant.github.io/refract/viewer/?src=https%3A%2F%2Fexample.org%2Fa.ndjson&embed=1&panel=reverts&theme=light",
		);
		const parsed = new URL(full);
		expect(parsed.searchParams.get("src")).toBe("https://example.org/a.ndjson");
		expect(parsed.searchParams.get("embed")).toBeNull();
		expect(parsed.searchParams.get("panel")).toBeNull();
		expect(parsed.searchParams.get("theme")).toBe("light");
	});

	it("isolates a single sub-panel (velocity) and renders provenance footer with Merkle hash", () => {
		setupDashboardDom();
		const href =
			"https://zz-plant.github.io/refract/viewer/?src=https%3A%2F%2Fexample.org%2Fbundle.json&embed=1&panel=velocity&theme=light";

		applyEmbedLayout(
			{ embed: true, panel: "velocity", theme: "light" },
			document,
			href,
			{ merkleRoot: "6aac2d6e94ccd08998b17e6c392c5022" },
		);

		expect(document.documentElement.getAttribute("data-theme")).toBe("light");
		expect(document.body.classList.contains("embed-mode")).toBe(true);
		expect(
			document
				.getElementById("panel-disputes")
				?.classList.contains("embed-hidden"),
		).toBe(false);
		expect(
			document
				.getElementById("panel-timeline")
				?.classList.contains("embed-hidden"),
		).toBe(true);
		expect(
			document
				.querySelector('[data-dispute-section="velocity"]')
				?.classList.contains("embed-hidden"),
		).toBe(false);
		expect(
			document
				.querySelector('[data-dispute-section="reverts"]')
				?.classList.contains("embed-hidden"),
		).toBe(true);

		const footer = document.getElementById("embed-footer");
		expect(footer?.textContent).toContain("Verified by Refract");
		expect(footer?.textContent).toContain("6aac2d6e94cc");
		const openLink = footer?.querySelector("a");
		expect(openLink?.getAttribute("href")).not.toContain("embed=1");
	});

	it("isolates diff panel and shows pinned event badge", () => {
		setupDashboardDom();
		const href =
			"https://zz-plant.github.io/refract/viewer/?embed=1&panel=diff&event=deadbeef1234";

		applyEmbedLayout(
			{ embed: true, panel: "diff", eventId: "deadbeef1234" },
			document,
			href,
			{ eventId: "deadbeef12345678" },
		);

		expect(
			document.getElementById("panel-diff")?.classList.contains("embed-hidden"),
		).toBe(false);
		expect(
			document
				.getElementById("panel-disputes")
				?.classList.contains("embed-hidden"),
		).toBe(true);
		expect(document.getElementById("embed-footer")?.textContent).toContain(
			"event:deadbeef1234",
		);
	});

	it("posts refract:resize height message when hosted in an iframe", () => {
		const postMessage = vi.fn();
		const fakeWin = {
			parent: { postMessage },
			document: { documentElement: { scrollHeight: 342 } },
		} as unknown as Window;

		notifyEmbedHeight(fakeWin);
		expect(postMessage).toHaveBeenCalledWith(
			{ type: "refract:resize", height: 342 },
			"*",
		);
	});

	it("renders Copy iframe toolbar control and writes snippet to clipboard", async () => {
		const container = document.createElement("div");
		document.body.appendChild(container);
		const writeText = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(navigator, "clipboard", {
			value: { writeText },
			configurable: true,
		});

		const ctrl = new EmbedSnippetControl(container);
		ctrl.setSelectedEventId("ev_777");

		const panelSelect = container.querySelector<HTMLSelectElement>(
			'select[aria-label="Embed panel"]',
		);
		const copyBtn =
			container.querySelector<HTMLButtonElement>(".embed-copy-btn");
		expect(panelSelect).not.toBeNull();
		expect(copyBtn).not.toBeNull();

		if (panelSelect) panelSelect.value = "diff";
		copyBtn?.click();

		await Promise.resolve();
		expect(writeText).toHaveBeenCalledTimes(1);
		const copied = writeText.mock.calls[0][0] as string;
		expect(copied).toContain("panel=diff");
		expect(copied).toContain("event=ev_777");
	});
});
