import { Throbber } from "./brand/Throbber.js";
import { CitationChurnChart } from "./citations/CitationChurnChart.js";
import { SourceChangeTable } from "./citations/SourceChangeTable.js";
import { EditVelocityChart } from "./disputes/EditVelocityChart.js";
import { RevertClusterDisplay } from "./disputes/RevertClusterDisplay.js";
import { TalkPageTimeline } from "./disputes/TalkPageTimeline.js";
import {
	applyEmbedLayout,
	EmbedSnippetControl,
	notifyEmbedHeight,
	parseEmbedOptions,
} from "./export/EmbedController.js";
import {
	copyToClipboard,
	eventToJson,
	eventToPrompt,
} from "./export/EventClipboard.js";
import { ImportUpload } from "./export/ImportUpload.js";
import { SchemaViewer } from "./export/SchemaViewer.js";
import { TimelineExport } from "./export/TimelineExport.js";
import { loadFromQueryParams } from "./export/UrlLoader.js";
import { CertaintyTimeline } from "./language/CertaintyTimeline.js";
import { WordingDiffCard } from "./language/WordingDiffCard.js";
import { DiffView } from "./timeline/DiffView.js";
import { EventFilter } from "./timeline/EventFilter.js";
import { matchesEventQuery } from "./timeline/EventSearch.js";
import { TimelineView } from "./timeline/TimelineView.js";
import { handleViewerKey } from "./timeline/ViewerShortcuts.js";
import type { EventType, EvidenceEvent } from "./types.js";
import "./styles/main.css";

let allEvents: EvidenceEvent[] = [];
const embedOptions = parseEmbedOptions(window.location.search);
let bundleMeta: {
	manifestHash?: string;
	merkleRoot?: string;
	bundleHash?: string;
	bundleFormat?: "evidence" | "verification";
} = {};

const timelineView = new TimelineView({
	container: document.getElementById("panel-timeline")!,
	onSelectEvent: (event) => {
		embedSnippetCtrl?.setSelectedEventId(event?.eventId);
		if (event) diffView.showDiff(event);
		else diffView.clear();
	},
});

const diffView = new DiffView(document.getElementById("panel-diff")!);

const citationChart = new CitationChurnChart(
	document.getElementById("panel-citations")!,
);
const certaintyTimeline = new CertaintyTimeline(
	document.getElementById("panel-certainty")!,
);

const schemaViewer = new SchemaViewer(document.getElementById("panel-schema")!);
const sourceChangeTable = new SourceChangeTable(
	document.getElementById("panel-source")!,
);
const wordingDiffCard = new WordingDiffCard(
	document.getElementById("panel-wording")!,
);

const disputesContainer = document.getElementById("panel-disputes")!;
const revertSection = document.createElement("div");
revertSection.setAttribute("data-dispute-section", "reverts");
const velocitySection = document.createElement("div");
velocitySection.setAttribute("data-dispute-section", "velocity");
const talkSection = document.createElement("div");
talkSection.setAttribute("data-dispute-section", "talk");
disputesContainer.appendChild(revertSection);
disputesContainer.appendChild(velocitySection);
disputesContainer.appendChild(talkSection);

const revertClusterDisplay = new RevertClusterDisplay(revertSection);
const editVelocityChart = new EditVelocityChart(velocitySection);
const talkPageTimeline = new TalkPageTimeline(talkSection);

const filter = new EventFilter({
	container: document.getElementById("filter-area")!,
	allTypes: [],
	onChange: (activeTypes) => {
		applyFilters(activeTypes);
	},
});

const exportArea = document.getElementById("export-area")!;
const exportCtrl = new TimelineExport(exportArea);
const embedSnippetCtrl = embedOptions.embed
	? null
	: new EmbedSnippetControl(exportArea);

applyEmbedLayout(embedOptions, document, window.location.href);

if (embedOptions.embed && typeof ResizeObserver !== "undefined") {
	const ro = new ResizeObserver(() => notifyEmbedHeight(window));
	ro.observe(document.body);
}

new ImportUpload(document.getElementById("import-area")!, (events) => {
	bundleMeta = {};
	applyLoadedEvents(events);
});

function selectPinnedEvent(events: EvidenceEvent[]): EvidenceEvent | undefined {
	if (events.length === 0) return undefined;
	if (embedOptions.eventId) {
		const exact = events.find((e) => e.eventId === embedOptions.eventId);
		if (exact) return exact;
		const prefix = events.find((e) =>
			e.eventId?.startsWith(embedOptions.eventId ?? ""),
		);
		if (prefix) return prefix;
	}
	return events[0];
}

function applyLoadedEvents(events: EvidenceEvent[]): void {
	document.body.classList.remove("loading");
	allEvents = events;
	exportCtrl.setData(events);
	const allTypes = collectEventTypes(events);
	filter.setTypes(allTypes);
	timelineView.setData(events);
	applyFilters(filter.getActiveTypes());

	const pinned = selectPinnedEvent(events);
	if (pinned) {
		diffView.showDiff(pinned);
		embedSnippetCtrl?.setSelectedEventId(pinned.eventId);
	}

	if (embedOptions.embed) {
		applyEmbedLayout(embedOptions, document, window.location.href, {
			...bundleMeta,
			eventId: embedOptions.panel === "diff" ? pinned?.eventId : undefined,
		});
		notifyEmbedHeight(window);
	}
}

async function loadInitialData(): Promise<void> {
	const statusEl = document.getElementById("import-status")!;
	const hasSrcParam = new URLSearchParams(window.location.search).has("src");
	const throbber = new Throbber(
		statusEl,
		hasSrcParam ? "Loading shared bundle" : "Loading sample events",
	);
	throbber.start();
	try {
		const remote = await loadFromQueryParams(
			window.location.search,
			window.location.href,
		);
		if (remote && remote.events.length > 0) {
			bundleMeta = {
				manifestHash: remote.manifestHash,
				merkleRoot: remote.merkleRoot,
				bundleHash: remote.bundleHash,
				bundleFormat: remote.bundleFormat,
			};
			if (remote.markers.length > 0) {
				editVelocityChart.setMarkers(remote.markers);
			}
			applyLoadedEvents(remote.events);
			return;
		}

		// BASE_URL is /refract/viewer/ on the published site, / under the dev server.
		const resp = await fetch(`${import.meta.env.BASE_URL}sample-data.jsonl`);
		const text = await resp.text();
		const lines = text.split("\n").filter((l) => l.trim().length > 0);
		const events: EvidenceEvent[] = lines.map((l) => JSON.parse(l));
		bundleMeta = {};
		applyLoadedEvents(events);
	} catch (err) {
		console.warn("Could not load initial data:", err);
		document.body.classList.remove("loading");
	} finally {
		throbber.stop();
		if (embedOptions.embed) notifyEmbedHeight(window);
	}
}

function collectEventTypes(events: EvidenceEvent[]): EventType[] {
	const set = new Set<EventType>();
	for (const e of events) {
		set.add(e.eventType);
	}
	return Array.from(set).sort();
}

// Every panel but the timeline. The timeline takes the full set once, on load,
// and a filter through applyFilter, so its count reads "3 of 12". Setting its
// data from here made the filtered set its total, and the count read "3 of 3".
function updateAll(events: EvidenceEvent[]): void {
	citationChart.setData(events);
	certaintyTimeline.setData(events);
	schemaViewer.setData(events as unknown as Record<string, unknown>[]);
	sourceChangeTable.setData(events);
	wordingDiffCard.setData(events);
	revertClusterDisplay.setData(events);
	editVelocityChart.setData(events);
	talkPageTimeline.setData(events);
}

let searchQuery = "";
const searchInput = document.getElementById(
	"event-search",
) as HTMLInputElement | null;

function applyFilters(activeTypes: Set<EventType>): void {
	const filtered = allEvents.filter(
		(e) => activeTypes.has(e.eventType) && matchesEventQuery(e, searchQuery),
	);
	timelineView.applyFilter(filtered);
	exportCtrl.setData(filtered);
	updateAll(filtered);
}

let searchTimer: ReturnType<typeof setTimeout> | undefined;
searchInput?.addEventListener("input", () => {
	searchQuery = searchInput.value;
	if (searchTimer !== undefined) clearTimeout(searchTimer);
	// Filtering rebuilds the timeline and every panel; wait for a short pause in
	// typing instead of doing that for each keystroke.
	searchTimer = setTimeout(() => {
		searchTimer = undefined;
		applyFilters(filter.getActiveTypes());
	}, 150);
});

searchInput?.addEventListener("keydown", (event) => {
	if (event.key === "Escape" && searchInput.value) {
		event.preventDefault();
		searchInput.value = "";
		searchQuery = "";
		applyFilters(filter.getActiveTypes());
	}
});

// ── Keyboard shortcuts and copy actions ──

let toastTimer = 0;
function showViewerToast(message: string): void {
	const toast = document.getElementById("viewer-toast");
	if (!toast) return;
	toast.textContent = message;
	toast.classList.add("show");
	window.clearTimeout(toastTimer);
	toastTimer = window.setTimeout(() => toast.classList.remove("show"), 1600);
}

const helpDialog = document.getElementById(
	"shortcut-help",
) as HTMLDialogElement | null;

function toggleHelp(): void {
	if (!helpDialog) return;
	if (helpDialog.open) {
		if (typeof helpDialog.close === "function") helpDialog.close();
		else helpDialog.removeAttribute("open");
	} else if (typeof helpDialog.showModal === "function") {
		helpDialog.showModal();
	} else {
		helpDialog.setAttribute("open", "");
	}
}

helpDialog
	?.querySelector(".shortcut-close")
	?.addEventListener("click", toggleHelp);
helpDialog?.addEventListener("click", (event) => {
	if (event.target === helpDialog) toggleHelp();
});
document.getElementById("help-open")?.addEventListener("click", toggleHelp);

function docsHref(path: string): string {
	const base = import.meta.env.BASE_URL;
	if (base === "/") return `https://zz-plant.github.io/refract/${path}`;
	return new URL(`../${path}`, window.location.href).href;
}
for (const link of document.querySelectorAll<HTMLAnchorElement>(
	"[data-doc-link]",
)) {
	link.href = docsHref(link.dataset.docLink ?? "");
}

window.addEventListener("keydown", (event) => {
	if (event.key === "Escape" && helpDialog?.open) {
		toggleHelp();
		return;
	}
	handleViewerKey(event, {
		next: () => timelineView.next(),
		previous: () => timelineView.previous(),
		first: () => timelineView.first(),
		last: () => timelineView.last(),
		focusSearch: () => {
			searchInput?.focus();
			searchInput?.select();
		},
		copyJson: () => {
			const selected = timelineView.getSelectedEvent();
			if (!selected) {
				showViewerToast("No event selected");
				return;
			}
			void copyToClipboard(eventToJson(selected)).then((copied) =>
				showViewerToast(copied ? "Copied event JSON" : "Copy failed"),
			);
		},
		copyPrompt: () => {
			const selected = timelineView.getSelectedEvent();
			if (!selected) {
				showViewerToast("No event selected");
				return;
			}
			void copyToClipboard(eventToPrompt(selected)).then((copied) =>
				showViewerToast(copied ? "Copied event prompt" : "Copy failed"),
			);
		},
		toggleHelp,
	});
});

loadInitialData();
