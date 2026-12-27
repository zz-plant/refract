export type EmbedPanel =
	| "velocity"
	| "reverts"
	| "talk"
	| "disputes"
	| "diff"
	| "citations"
	| "sources"
	| "certainty"
	| "timeline"
	| "wording";

export type EmbedTheme = "dark" | "light";

export interface EmbedOptions {
	embed: boolean;
	panel?: EmbedPanel;
	eventId?: string;
	theme?: EmbedTheme;
}

export interface EmbedProvenanceMeta {
	merkleRoot?: string;
	manifestHash?: string;
	bundleHash?: string;
	bundleFormat?: "evidence" | "verification";
	eventId?: string;
}

export const EMBED_PANEL_LABELS: ReadonlyArray<[EmbedPanel, string]> = [
	["velocity", "Edit velocity"],
	["diff", "Selected diff"],
	["reverts", "Revert loops"],
	["citations", "Citation churn"],
	["sources", "Source changes"],
	["certainty", "Certainty drift"],
	["timeline", "Event timeline"],
	["wording", "Wording diffs"],
	["talk", "Talk activity"],
	["disputes", "All disputes"],
];

const VALID_PANELS = new Set<string>(EMBED_PANEL_LABELS.map(([id]) => id));

const PANEL_TO_ELEMENT_ID: Record<EmbedPanel, string> = {
	velocity: "panel-disputes",
	reverts: "panel-disputes",
	talk: "panel-disputes",
	disputes: "panel-disputes",
	diff: "panel-diff",
	citations: "panel-citations",
	sources: "panel-source",
	certainty: "panel-certainty",
	timeline: "panel-timeline",
	wording: "panel-wording",
};

const PANEL_DEFAULT_HEIGHT: Record<EmbedPanel, number> = {
	velocity: 320,
	reverts: 360,
	talk: 320,
	disputes: 520,
	diff: 340,
	citations: 320,
	sources: 380,
	certainty: 320,
	timeline: 460,
	wording: 380,
};

/** Parse `?embed=1&panel=...&event=...&theme=light|dark` from a URL search string. */
export function parseEmbedOptions(search: string): EmbedOptions {
	const params = new URLSearchParams(search);
	const embedRaw = params.get("embed")?.trim().toLowerCase();
	const embed = embedRaw === "1" || embedRaw === "true";

	const panelRaw = params.get("panel")?.trim().toLowerCase();
	const panel =
		panelRaw && VALID_PANELS.has(panelRaw)
			? (panelRaw as EmbedPanel)
			: undefined;

	const eventRaw = params.get("event")?.trim();
	const eventId = eventRaw && eventRaw.length > 0 ? eventRaw : undefined;

	const themeRaw = params.get("theme")?.trim().toLowerCase();
	const theme: EmbedTheme | undefined =
		themeRaw === "light" || themeRaw === "dark" ? themeRaw : undefined;

	return {
		embed,
		...(panel ? { panel } : {}),
		...(eventId ? { eventId } : {}),
		...(theme ? { theme } : {}),
	};
}

/** Build a clean shareable embed URL preserving `?src=` and `?markers=` if present. */
export function buildEmbedUrl(
	currentHref: string,
	options: { panel: EmbedPanel; theme?: EmbedTheme; eventId?: string },
): string {
	const url = new URL(currentHref);
	const next = new URL(url.origin + url.pathname);
	const src = url.searchParams.get("src");
	const markers = url.searchParams.get("markers");
	if (src) next.searchParams.set("src", src);
	if (markers) next.searchParams.set("markers", markers);
	next.searchParams.set("embed", "1");
	next.searchParams.set("panel", options.panel);
	if (options.panel === "diff" && options.eventId) {
		next.searchParams.set("event", options.eventId);
	}
	if (options.theme) {
		next.searchParams.set("theme", options.theme);
	}
	return next.href;
}

/** Build the full-viewer URL for the provenance footer link (strips `embed` and `panel`). */
export function buildFullViewerUrl(currentHref: string): string {
	const url = new URL(currentHref);
	url.searchParams.delete("embed");
	url.searchParams.delete("panel");
	return url.href;
}

/** Generate a copy-pasteable HTML `<iframe>` snippet for an embeddable Refract panel. */
export function buildEmbedSnippet(
	currentHref: string,
	options: {
		panel: EmbedPanel;
		theme?: EmbedTheme;
		eventId?: string;
		height?: number;
	},
): string {
	const src = buildEmbedUrl(currentHref, options);
	const height = options.height ?? PANEL_DEFAULT_HEIGHT[options.panel];
	const escapedSrc = src.replace(/"/g, "&quot;");
	return `<iframe src="${escapedSrc}" width="100%" height="${height}" style="border:0;border-radius:10px;" loading="lazy" title="Refract ${options.panel} visualization"></iframe>`;
}

/**
 * Apply theme and chromeless single-panel layout when `?embed=1` is set.
 * Safe to call multiple times (e.g. initial load + after bundle metadata loads).
 */
export function applyEmbedLayout(
	options: EmbedOptions,
	doc: Document,
	currentHref: string,
	meta?: EmbedProvenanceMeta,
): void {
	if (options.theme) {
		doc.documentElement.setAttribute("data-theme", options.theme);
	}

	if (!options.embed) return;

	doc.body.classList.add("embed-mode");

	const targetPanel: EmbedPanel = options.panel ?? "velocity";
	const targetElementId = PANEL_TO_ELEMENT_ID[targetPanel];

	const panels = doc.querySelectorAll<HTMLElement>(".panel");
	for (const panel of panels) {
		if (panel.id === targetElementId) {
			panel.classList.remove("embed-hidden");
		} else {
			panel.classList.add("embed-hidden");
		}
	}

	// Hide empty layout containers so the target panel takes 100% width with no gaps
	const layoutContainers = ["dashboard", "dashboard-side", "dashboard-row2"];
	for (const id of layoutContainers) {
		const el = doc.getElementById(id);
		if (!el) continue;
		const hasVisiblePanel = Boolean(
			el.querySelector(".panel:not(.embed-hidden)"),
		);
		el.classList.toggle("embed-hidden", !hasVisiblePanel);
	}

	// Sub-section isolation inside #panel-disputes (velocity / reverts / talk)
	if (targetElementId === "panel-disputes") {
		const disputesEl = doc.getElementById("panel-disputes");
		if (disputesEl) {
			const subSections = disputesEl.querySelectorAll<HTMLElement>(
				"[data-dispute-section]",
			);
			for (const sec of subSections) {
				const kind = sec.getAttribute("data-dispute-section");
				const visible = targetPanel === "disputes" || kind === targetPanel;
				sec.classList.toggle("embed-hidden", !visible);
			}
		}
	}

	// Render or update compact provenance footer
	const appEl = doc.getElementById("app") ?? doc.body;
	let footer = doc.getElementById("embed-footer");
	if (!footer) {
		footer = doc.createElement("footer");
		footer.id = "embed-footer";
		footer.className = "embed-footer";
		appEl.appendChild(footer);
	}

	footer.innerHTML = "";

	const left = doc.createElement("span");
	left.className = "embed-footer-meta";
	const badge = doc.createElement("span");
	badge.className = "embed-verified-badge";
	const shortHash = (
		meta?.merkleRoot ??
		meta?.manifestHash ??
		meta?.bundleHash
	)?.slice(0, 12);
	const label =
		meta?.bundleFormat === "evidence"
			? "Evidence bundle"
			: "Verified by Refract";
	badge.textContent = shortHash
		? `${label} · SHA-256 ${shortHash}…`
		: "Deterministic observation by Refract";
	left.appendChild(badge);

	if (meta?.eventId) {
		const evTag = doc.createElement("span");
		evTag.className = "embed-event-tag";
		evTag.textContent = `event:${meta.eventId.slice(0, 12)}`;
		left.appendChild(evTag);
	}

	const link = doc.createElement("a");
	link.className = "embed-open-link";
	link.href = buildFullViewerUrl(currentHref);
	link.target = "_blank";
	link.rel = "noopener noreferrer";
	link.textContent = "Open full viewer ↗";

	footer.appendChild(left);
	footer.appendChild(link);
}

/**
 * Notify a host page of the embed's rendered height via `postMessage` so the
 * host can auto-resize the `<iframe>` without scrollbars.
 */
export function notifyEmbedHeight(win: Window = window): void {
	if (!win.parent || win.parent === win) return;
	const height = Math.ceil(win.document.documentElement.scrollHeight);
	if (height <= 0) return;
	win.parent.postMessage({ type: "refract:resize", height }, "*");
}

/**
 * Compact toolbar control allowing any viewer user to copy a ready-to-paste
 * `<iframe>` embed snippet for the chosen panel (or currently selected diff).
 */
export class EmbedSnippetControl {
	private container: HTMLElement;
	private selectedEventId: string | undefined;

	constructor(container: HTMLElement) {
		this.container = container;
		this.render();
	}

	setSelectedEventId(eventId: string | undefined): void {
		this.selectedEventId = eventId;
	}

	private render(): void {
		const wrap = document.createElement("span");
		wrap.className = "embed-controls";

		const panelSelect = document.createElement("select");
		panelSelect.setAttribute("aria-label", "Embed panel");
		for (const [id, label] of EMBED_PANEL_LABELS) {
			const opt = document.createElement("option");
			opt.value = id;
			opt.textContent = `Embed: ${label}`;
			panelSelect.appendChild(opt);
		}

		const themeSelect = document.createElement("select");
		themeSelect.setAttribute("aria-label", "Embed theme");
		for (const [val, label] of [
			["light", "Light"],
			["dark", "Dark"],
		] as const) {
			const opt = document.createElement("option");
			opt.value = val;
			opt.textContent = label;
			themeSelect.appendChild(opt);
		}

		const copyBtn = document.createElement("button");
		copyBtn.type = "button";
		copyBtn.className = "export-btn embed-copy-btn";
		copyBtn.textContent = "Copy iframe";

		const status = document.createElement("span");
		status.className = "embed-copy-status";
		status.style.display = "none";

		copyBtn.addEventListener("click", async () => {
			const snippet = buildEmbedSnippet(window.location.href, {
				panel: panelSelect.value as EmbedPanel,
				theme: themeSelect.value as EmbedTheme,
				eventId: this.selectedEventId,
			});

			let copied = false;
			try {
				if (navigator.clipboard?.writeText) {
					await navigator.clipboard.writeText(snippet);
					copied = true;
				}
			} catch {
				copied = false;
			}

			status.textContent = copied ? "Copied iframe!" : snippet;
			status.style.display = "inline";
			setTimeout(() => {
				status.style.display = "none";
			}, 3000);
		});

		wrap.appendChild(panelSelect);
		wrap.appendChild(themeSelect);
		wrap.appendChild(copyBtn);
		wrap.appendChild(status);
		this.container.appendChild(wrap);
	}
}
