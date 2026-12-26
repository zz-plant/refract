import type { EvidenceEvent } from "../types.js";

/** The words an event can be found by: type, section, wording and facts. */
export function eventSearchText(event: EvidenceEvent): string {
	const facts = (event.deterministicFacts ?? []).flatMap((fact) => [
		fact.fact ?? "",
		fact.detail ?? "",
	]);
	return [
		event.eventType.replace(/_/g, " "),
		event.section ?? "",
		event.before ?? "",
		event.after ?? "",
		event.modelInterpretation?.semanticChange ?? "",
		...facts,
	]
		.join(" ")
		.toLowerCase();
}

/** True when every word of the query appears in the event's searchable text. */
export function matchesEventQuery(
	event: EvidenceEvent,
	query: string,
): boolean {
	const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	if (terms.length === 0) return true;
	const text = eventSearchText(event);
	return terms.every((term) => text.includes(term));
}
