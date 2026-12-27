import type { EventType } from "./types.js";

/** Human-readable event type for display, e.g. "sentence_first_seen" -> "Sentence first seen". */
export function formatEventType(type: EventType): string {
	const words = type.replace(/_/g, " ");
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Compact event type for filter chips, e.g. "sentence_first_seen" -> "sentence first seen". */
export function formatEventTypeShort(type: EventType): string {
	return type.replace(/_/g, " ");
}
