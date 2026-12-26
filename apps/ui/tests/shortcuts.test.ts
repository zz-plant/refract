import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	eventPermalink,
	eventToJson,
	eventToPrompt,
} from "../src/export/EventClipboard.js";
import { matchesEventQuery } from "../src/timeline/EventSearch.js";
import { TimelineView } from "../src/timeline/TimelineView.js";
import {
	handleViewerKey,
	type ViewerShortcutHandlers,
} from "../src/timeline/ViewerShortcuts.js";
import type { EvidenceEvent } from "../src/types.js";

function makeEvent(id: string, revision: number): EvidenceEvent {
	return {
		eventId: id,
		eventType: "sentence_modified",
		fromRevisionId: revision,
		toRevisionId: revision + 1,
		timestamp: "2026-06-01T08:00:00Z",
		section: "Lead",
		before: "Old wording.",
		after: "New wording.",
		deterministicFacts: [{ fact: "Wording changed" }],
		layer: "observed",
	};
}

describe("EventClipboard", () => {
	const event = makeEvent("evt-1", 10);

	it("serializes an event as JSON", () => {
		expect(JSON.parse(eventToJson(event))).toEqual(event);
	});

	it("builds an agent prompt with context and the raw event", () => {
		const prompt = eventToPrompt(event);
		expect(prompt).toContain("sentence_modified");
		expect(prompt).toContain("r10 → r11");
		expect(prompt).toContain("Wording changed");
		expect(prompt).toContain(eventToJson(event));
		expect(prompt).toContain("Do not invent facts");
	});

	it("builds a permalink that pins the event and keeps src", () => {
		const link = eventPermalink(
			"https://zz-plant.github.io/refract/viewer/?src=../pluto-events.ndjson",
			event,
		);
		expect(link).not.toBeNull();
		const url = new URL(link ?? "");
		expect(url.searchParams.get("event")).toBe("evt-1");
		expect(url.searchParams.get("src")).toBe("../pluto-events.ndjson");
	});

	it("returns no permalink when the event has no ID", () => {
		const withoutId = { ...event, eventId: undefined };
		expect(eventPermalink("https://example.org/viewer/", withoutId)).toBeNull();
	});
});

describe("TimelineView keyboard navigation", () => {
	let container: HTMLElement;

	beforeEach(() => {
		container = document.createElement("div");
	});

	it("moves through filtered events with next, previous, first and last", () => {
		const onSelect = vi.fn();
		const view = new TimelineView({ container, onSelectEvent: onSelect });
		const events = [
			makeEvent("evt-1", 1),
			makeEvent("evt-2", 2),
			makeEvent("evt-3", 3),
		];
		view.setData(events);
		expect(view.getSelectedEvent()?.eventId).toBe("evt-1");

		view.next();
		expect(view.getSelectedEvent()?.eventId).toBe("evt-2");
		view.next();
		view.next();
		expect(view.getSelectedEvent()?.eventId).toBe("evt-3");
		view.previous();
		expect(view.getSelectedEvent()?.eventId).toBe("evt-2");
		view.first();
		expect(view.getSelectedEvent()?.eventId).toBe("evt-1");
		view.previous();
		expect(view.getSelectedEvent()?.eventId).toBe("evt-1");
		view.last();
		expect(view.getSelectedEvent()?.eventId).toBe("evt-3");
		expect(onSelect).toHaveBeenCalled();
	});

	it("stays put when no events are listed", () => {
		const view = new TimelineView({ container });
		view.setData([]);
		view.next();
		view.previous();
		view.first();
		view.last();
		expect(view.getSelectedEvent()).toBeNull();
	});
});

describe("handleViewerKey", () => {
	function handlers(): ViewerShortcutHandlers {
		return {
			next: vi.fn(),
			previous: vi.fn(),
			first: vi.fn(),
			last: vi.fn(),
			focusSearch: vi.fn(),
			copyJson: vi.fn(),
			copyPrompt: vi.fn(),
			toggleHelp: vi.fn(),
		};
	}

	function key(k: string, target: EventTarget | null = null) {
		return {
			key: k,
			target,
			metaKey: false,
			ctrlKey: false,
			altKey: false,
		};
	}

	it("maps navigation and copy keys", () => {
		const h = handlers();
		expect(handleViewerKey(key("j"), h)).toBe(true);
		expect(handleViewerKey(key("ArrowDown"), h)).toBe(true);
		expect(h.next).toHaveBeenCalledTimes(2);
		expect(handleViewerKey(key("k"), h)).toBe(true);
		expect(handleViewerKey(key("ArrowUp"), h)).toBe(true);
		expect(h.previous).toHaveBeenCalledTimes(2);
		expect(handleViewerKey(key("g"), h)).toBe(true);
		expect(h.first).toHaveBeenCalledTimes(1);
		expect(handleViewerKey(key("G"), h)).toBe(true);
		expect(h.last).toHaveBeenCalledTimes(1);
		expect(handleViewerKey(key("/"), h)).toBe(true);
		expect(h.focusSearch).toHaveBeenCalledTimes(1);
		expect(handleViewerKey(key("c"), h)).toBe(true);
		expect(h.copyJson).toHaveBeenCalledTimes(1);
		expect(handleViewerKey(key("p"), h)).toBe(true);
		expect(h.copyPrompt).toHaveBeenCalledTimes(1);
		expect(handleViewerKey(key("?"), h)).toBe(true);
		expect(h.toggleHelp).toHaveBeenCalledTimes(1);
	});

	it("matches search queries against event text and facts", () => {
		const event = makeEvent("evt-search", 4);
		event.deterministicFacts = [
			{ fact: "Wording changed", detail: "similarity=0.82" },
		];
		expect(matchesEventQuery(event, "")).toBe(true);
		expect(matchesEventQuery(event, "wording")).toBe(true);
		expect(matchesEventQuery(event, "lead wording")).toBe(true);
		expect(matchesEventQuery(event, "similarity")).toBe(true);
		expect(matchesEventQuery(event, "citation")).toBe(false);
	});

	it("ignores typing in inputs and modified keys", () => {
		const h = handlers();
		const input = document.createElement("input");
		expect(handleViewerKey(key("j", input), h)).toBe(false);
		expect(handleViewerKey({ ...key("j"), metaKey: true }, h)).toBe(false);
		expect(handleViewerKey({ ...key("j"), ctrlKey: true }, h)).toBe(false);
		expect(handleViewerKey(key("x"), h)).toBe(false);
		expect(h.next).not.toHaveBeenCalled();
	});
});
