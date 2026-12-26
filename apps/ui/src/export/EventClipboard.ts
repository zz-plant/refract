import type { EvidenceEvent } from "../types.js";

/** The selected event as pretty-printed JSON. */
export function eventToJson(event: EvidenceEvent): string {
	return JSON.stringify(event, null, 2);
}

/** The selected event as a prompt an agent can read and summarize. */
export function eventToPrompt(event: EvidenceEvent): string {
	const facts = (event.deterministicFacts ?? [])
		.map((fact) => `- ${fact.fact}`)
		.join("\n");
	const context = [
		`Event type: ${event.eventType}`,
		`Revisions: r${event.fromRevisionId} → r${event.toRevisionId}`,
		`Timestamp: ${event.timestamp}`,
		event.section ? `Section: ${event.section}` : "",
	]
		.filter(Boolean)
		.join("\n");
	return [
		"Inspect this Refract evidence event.",
		"",
		context,
		facts ? `\nFacts:\n${facts}` : "",
		"",
		"Raw event:",
		eventToJson(event),
		"",
		"Summarize what changed and cite the revision IDs. Do not invent facts beyond the event.",
	].join("\n");
}

/** A link to this viewer with the event pinned, or null when the event has no ID. */
export function eventPermalink(
	currentHref: string,
	event: EvidenceEvent,
): string | null {
	if (!event.eventId) return null;
	const url = new URL(currentHref);
	url.searchParams.set("event", event.eventId);
	return url.href;
}

/** Copy text to the clipboard; false when access is denied or unavailable. */
export async function copyToClipboard(text: string): Promise<boolean> {
	try {
		if (!navigator.clipboard?.writeText) return false;
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		return false;
	}
}
