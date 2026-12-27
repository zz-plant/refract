// Site-wide client primitives: the command palette, copy-as-agent-prompt on
// code blocks, copy buttons, and the keyboard shortcut sheet.
import { BASE } from "../../site.mjs";
import { startRum } from "./rum";

interface PaletteItem {
	kind: string;
	title: string;
	subtitle?: string;
	href?: string;
	keywords?: string;
	copy?: string;
}

interface PagefindResult {
	url: string;
	excerpt: string;
	meta: { title?: string };
}

interface PagefindModule {
	search: (query: string) => Promise<{
		results: Array<{ data: () => Promise<PagefindResult> }>;
	}>;
}

const KIND_LABELS: Record<string, string> = {
	action: "action",
	command: "command",
	mcp: "mcp",
	event: "event",
	page: "page",
	fulltext: "full-text",
};

const KIND_ORDER = ["action", "command", "mcp", "event", "page", "fulltext"];

let toastTimer = 0;

function isEditable(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	return (
		target instanceof HTMLInputElement ||
		target instanceof HTMLTextAreaElement ||
		target instanceof HTMLSelectElement ||
		target.isContentEditable
	);
}

function toast(message: string): void {
	const element = document.getElementById("site-toast");
	if (!element) return;
	element.textContent = message;
	element.classList.add("show");
	window.clearTimeout(toastTimer);
	toastTimer = window.setTimeout(() => element.classList.remove("show"), 1600);
}

async function copyText(text: string, message = "Copied"): Promise<boolean> {
	try {
		if (navigator.clipboard?.writeText) {
			await navigator.clipboard.writeText(text);
			toast(message);
			return true;
		}
	} catch {
		// Clipboard access can be denied; report it instead of failing silently.
	}
	toast("Copy failed");
	return false;
}

// ── Copy as agent prompt ──

function codeTextOf(pre: Element): string {
	const lines = pre.querySelectorAll(".ec-line");
	if (lines.length > 0) {
		return Array.from(lines, (line) => line.textContent ?? "").join("\n");
	}
	return pre.textContent ?? "";
}

function agentPromptFor(code: string, language: string): string {
	const title =
		document.querySelector("h1")?.textContent?.trim() || document.title;
	const page = window.location.href;
	const lead =
		language === "json"
			? `Use this configuration from the Refract docs page "${title}" (${page}):`
			: `Run this command from the Refract docs page "${title}" (${page}):`;
	return `${lead}\n\n${code}\n\nApply the block as written. Report only actual output; do not invent results.`;
}

function enhanceCodeBlocks(): void {
	for (const pre of document.querySelectorAll(".expressive-code pre")) {
		const figure = pre.closest("figure");
		const copyArea = figure?.querySelector(".copy");
		if (!figure || !copyArea || copyArea.querySelector(".copy-prompt-btn")) {
			continue;
		}
		// Scrollable code blocks need a keyboard focus target for keyboard users.
		pre.tabIndex = 0;
		const language = pre.getAttribute("data-language") ?? "";
		const button = document.createElement("button");
		button.type = "button";
		button.className = "copy-prompt-btn";
		button.textContent = "Copy prompt";
		button.title = "Copy this block as an agent prompt";
		button.addEventListener("click", async () => {
			const copied = await copyText(
				agentPromptFor(codeTextOf(pre), language),
				"Copied prompt",
			);
			if (!copied) return;
			const previous = button.textContent;
			button.textContent = "Copied";
			button.classList.add("copied");
			window.setTimeout(() => {
				button.textContent = previous;
				button.classList.remove("copied");
			}, 1600);
		});
		copyArea.appendChild(button);
	}
}

// ── Command palette ──

const paletteDialog = document.getElementById(
	"command-palette",
) as HTMLDialogElement | null;
const paletteInput = document.getElementById(
	"command-palette-input",
) as HTMLInputElement | null;
const paletteResults = document.getElementById("command-palette-results");
const shortcutDialog = document.getElementById(
	"shortcut-dialog",
) as HTMLDialogElement | null;

let paletteItems: PaletteItem[] = [];
let paletteLoaded = false;
let paletteLoading: Promise<void> | null = null;
let visibleResults: PaletteItem[] = [];
let activeIndex = 0;
let pagefindModule: Promise<PagefindModule | null> | null = null;
let searchSeq = 0;

function loadPaletteIndex(): Promise<void> {
	if (paletteLoaded) return Promise.resolve();
	if (!paletteLoading) {
		paletteLoading = fetch(`${BASE}palette-index.json`)
			.then((response) => (response.ok ? response.json() : { items: [] }))
			.then((data: { items?: PaletteItem[] }) => {
				paletteItems = data.items ?? [];
				paletteLoaded = true;
			})
			.catch(() => {
				paletteItems = [];
			});
	}
	return paletteLoading;
}

function loadPagefind(): Promise<PagefindModule | null> {
	if (!pagefindModule) {
		const url = `${BASE}pagefind/pagefind.js`;
		pagefindModule = import(/* @vite-ignore */ url)
			.then((module) => module as PagefindModule)
			.catch(() => null);
	}
	return pagefindModule;
}

function withBase(url: string): string {
	if (url.startsWith(BASE)) return url;
	return `${BASE}${url.replace(/^\/+/, "")}`;
}

function scoreItem(item: PaletteItem, query: string): number {
	const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
	if (terms.length === 0) return 1;
	const title = item.title.toLowerCase();
	const haystack =
		`${title} ${item.subtitle ?? ""} ${item.keywords ?? ""}`.toLowerCase();
	if (!terms.every((term) => haystack.includes(term))) return 0;
	let score = 10;
	if (terms.every((term) => title.includes(term))) score += 20;
	if (title.startsWith(terms[0])) score += 10;
	return score;
}

function updateSelection(): void {
	if (!paletteResults) return;
	const rows = paletteResults.querySelectorAll<HTMLButtonElement>(".cmd-item");
	rows.forEach((row, index) => {
		const selected = index === activeIndex;
		row.classList.toggle("selected", selected);
		row.setAttribute("aria-selected", String(selected));
		if (selected) row.scrollIntoView?.({ block: "nearest" });
	});
}

function execute(item: PaletteItem): void {
	if (item.copy) {
		void copyText(item.copy, "Copied MCP config");
		closePalette();
		return;
	}
	if (item.href) {
		window.location.href = item.href;
		closePalette();
	}
}

function renderPalette(pagefindItems: PaletteItem[] = []): void {
	if (!paletteResults) return;
	const query = paletteInput?.value.trim() ?? "";
	let results: PaletteItem[];

	if (!query) {
		const byKind = new Map<string, PaletteItem[]>();
		for (const item of paletteItems) {
			const list = byKind.get(item.kind) ?? [];
			list.push(item);
			byKind.set(item.kind, list);
		}
		results = KIND_ORDER.flatMap((kind) => {
			const limit = kind === "page" ? 8 : kind === "event" ? 0 : 12;
			return (byKind.get(kind) ?? []).slice(0, limit);
		});
	} else {
		results = paletteItems
			.map((item) => ({ item, score: scoreItem(item, query) }))
			.filter(({ score }) => score > 0)
			.sort(
				(a, b) =>
					b.score - a.score ||
					KIND_ORDER.indexOf(a.item.kind) - KIND_ORDER.indexOf(b.item.kind),
			)
			.map(({ item }) => item);
	}

	const seenHrefs = new Set(
		results.flatMap((item) => (item.href ? [item.href] : [])),
	);
	visibleResults = [
		...results,
		...pagefindItems.filter((item) => !item.href || !seenHrefs.has(item.href)),
	].slice(0, 40);
	if (activeIndex >= visibleResults.length) activeIndex = 0;

	paletteResults.textContent = "";
	if (visibleResults.length === 0) {
		const empty = document.createElement("div");
		empty.className = "cmd-empty";
		empty.textContent = query
			? "No matches."
			: paletteLoaded
				? "No actions loaded."
				: "Loading…";
		paletteResults.appendChild(empty);
		return;
	}

	visibleResults.forEach((item, index) => {
		const row = document.createElement("button");
		row.type = "button";
		row.className = "cmd-item";
		row.setAttribute("role", "option");
		row.setAttribute("aria-selected", String(index === activeIndex));
		if (index === activeIndex) row.classList.add("selected");

		const kind = document.createElement("span");
		kind.className = "cmd-kind";
		kind.textContent = KIND_LABELS[item.kind] ?? item.kind;

		const body = document.createElement("span");
		body.className = "cmd-text";
		const title = document.createElement("span");
		title.className = "cmd-title";
		title.textContent = item.title;
		body.appendChild(title);
		if (item.subtitle) {
			const subtitle = document.createElement("span");
			subtitle.className = "cmd-subtitle";
			subtitle.textContent = item.subtitle;
			body.appendChild(subtitle);
		}

		row.appendChild(kind);
		row.appendChild(body);
		row.addEventListener("mouseenter", () => {
			if (activeIndex !== index) {
				activeIndex = index;
				updateSelection();
			}
		});
		row.addEventListener("click", () => execute(item));
		paletteResults.appendChild(row);
	});
}

async function updatePagefindResults(): Promise<void> {
	const query = paletteInput?.value.trim() ?? "";
	const seq = ++searchSeq;
	if (query.length < 2) {
		renderPalette();
		return;
	}
	const pagefind = await loadPagefind();
	if (seq !== searchSeq) return;
	if (!pagefind) {
		renderPalette();
		return;
	}
	try {
		const search = await pagefind.search(query);
		if (seq !== searchSeq) return;
		const data = await Promise.all(
			search.results.slice(0, 5).map((result) => result.data()),
		);
		const items: PaletteItem[] = data.map((result) => ({
			kind: "fulltext",
			title: result.meta.title || result.url,
			subtitle: result.excerpt.replace(/<[^>]+>/g, "").trim(),
			href: withBase(result.url),
		}));
		renderPalette(items);
	} catch {
		renderPalette();
	}
}

function openPalette(initialQuery = ""): void {
	if (!paletteDialog || !paletteInput) return;
	if (!paletteDialog.open) {
		if (typeof paletteDialog.showModal === "function") {
			paletteDialog.showModal();
		} else {
			paletteDialog.setAttribute("open", "");
		}
	}
	paletteInput.value = initialQuery;
	paletteInput.focus();
	activeIndex = 0;
	renderPalette();
	void loadPaletteIndex().then(() => {
		renderPalette();
		void updatePagefindResults();
	});
}

function closePalette(): void {
	if (!paletteDialog) return;
	if (typeof paletteDialog.close === "function" && paletteDialog.open) {
		paletteDialog.close();
	} else {
		paletteDialog.removeAttribute("open");
	}
}

function toggleShortcuts(): void {
	if (!shortcutDialog) return;
	if (shortcutDialog.open) {
		closeShortcuts();
	} else if (typeof shortcutDialog.showModal === "function") {
		shortcutDialog.showModal();
	} else {
		shortcutDialog.setAttribute("open", "");
	}
}

function closeShortcuts(): void {
	if (!shortcutDialog) return;
	if (typeof shortcutDialog.close === "function" && shortcutDialog.open) {
		shortcutDialog.close();
	} else {
		shortcutDialog.removeAttribute("open");
	}
}

paletteInput?.addEventListener("input", () => {
	activeIndex = 0;
	renderPalette();
	void updatePagefindResults();
});

paletteInput?.addEventListener("keydown", (event) => {
	if (event.key === "ArrowDown") {
		event.preventDefault();
		if (visibleResults.length > 0) {
			activeIndex = (activeIndex + 1) % visibleResults.length;
			updateSelection();
		}
	} else if (event.key === "ArrowUp") {
		event.preventDefault();
		if (visibleResults.length > 0) {
			activeIndex =
				(activeIndex - 1 + visibleResults.length) % visibleResults.length;
			updateSelection();
		}
	} else if (event.key === "Enter") {
		event.preventDefault();
		const item = visibleResults[activeIndex];
		if (item) execute(item);
	} else if (event.key === "Escape") {
		event.preventDefault();
		closePalette();
	}
});

paletteDialog?.addEventListener("click", (event) => {
	if (event.target === paletteDialog) closePalette();
});
shortcutDialog?.addEventListener("click", (event) => {
	if (event.target === shortcutDialog) closeShortcuts();
});
shortcutDialog
	?.querySelector(".shortcut-close")
	?.addEventListener("click", closeShortcuts);

// Capture phase so these run before Starlight's own search shortcut and button.
window.addEventListener(
	"keydown",
	(event) => {
		if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
			event.preventDefault();
			event.stopImmediatePropagation();
			if (paletteDialog?.open) closePalette();
			else openPalette();
			return;
		}
		if (
			isEditable(event.target) ||
			event.metaKey ||
			event.ctrlKey ||
			event.altKey
		) {
			return;
		}
		if (event.key === "/") {
			event.preventDefault();
			event.stopImmediatePropagation();
			openPalette();
		} else if (event.key === "?") {
			event.preventDefault();
			event.stopImmediatePropagation();
			toggleShortcuts();
		} else if (event.key === "Escape") {
			if (paletteDialog?.open) closePalette();
			if (shortcutDialog?.open) closeShortcuts();
		}
	},
	true,
);

window.addEventListener(
	"click",
	(event) => {
		if (!(event.target instanceof Element)) return;
		const trigger = event.target.closest("button[data-open-modal]");
		if (!trigger) return;
		event.preventDefault();
		event.stopImmediatePropagation();
		openPalette();
	},
	true,
);

document.addEventListener("click", (event) => {
	if (!(event.target instanceof Element)) return;
	const trigger = event.target.closest<HTMLElement>("[data-copy-text]");
	if (!trigger) return;
	const text = trigger.dataset.copyText;
	if (!text) return;
	void copyText(text, "Copied MCP config").then((copied) => {
		if (!copied) return;
		const original = trigger.textContent;
		trigger.textContent = "Copied";
		window.setTimeout(() => {
			trigger.textContent = original;
		}, 1600);
	});
});

function enhanceHeroLog(): void {
	const root = document.querySelector<HTMLElement>("[data-hero-log]");
	if (!root) return;
	const sentence = root.querySelector<HTMLElement>("[data-hero-sentence]");
	const time = root.querySelector<HTMLElement>("[data-hero-time]");
	const link = root.querySelector<HTMLAnchorElement>("[data-hero-link]");
	const points = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-hero-point]"),
	);
	if (!sentence || points.length === 0) return;
	const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
	const select = (point: HTMLButtonElement, animate: boolean) => {
		for (const candidate of points) {
			candidate.setAttribute("aria-pressed", String(candidate === point));
		}
		sentence.innerHTML = point.dataset.sentence ?? "";
		if (time) time.textContent = point.dataset.time ?? "";
		if (link && point.dataset.link) link.href = point.dataset.link;
		if (animate && !reduceMotion.matches && sentence.animate) {
			sentence.animate(
				[
					{ opacity: 0.2, transform: "translateY(4px)" },
					{ opacity: 1, transform: "translateY(0)" },
				],
				{ duration: 220, easing: "cubic-bezier(.2,.8,.2,1)" },
			);
		}
	};
	points.forEach((point, index) => {
		point.addEventListener("click", () => select(point, true));
		point.addEventListener("keydown", (event) => {
			if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
			event.preventDefault();
			const offset = event.key === "ArrowRight" ? 1 : -1;
			const next = points[(index + offset + points.length) % points.length];
			next.focus();
			select(next, true);
		});
	});
}

function labelSearchButton(): void {
	const button = document.querySelector<HTMLButtonElement>(
		"button[data-open-modal]",
	);
	if (!button) return;
	const label = button.querySelector<HTMLElement>("span[aria-hidden='true']");
	// On desktop let the visible "Search" text and shortcut name the button, so
	// the accessible name always matches the visible text; on mobile the text is
	// hidden, so keep an explicit label.
	if (window.matchMedia("(min-width: 50rem)").matches) {
		button.removeAttribute("aria-label");
		label?.removeAttribute("aria-hidden");
	} else {
		button.setAttribute("aria-label", "Search");
		label?.setAttribute("aria-hidden", "true");
	}
}
startRum();
enhanceHeroLog();
labelSearchButton();
window
	.matchMedia("(min-width: 50rem)")
	.addEventListener("change", labelSearchButton);
enhanceCodeBlocks();
