import type { EvidenceEvent } from "@refract-org/evidence-graph";

export interface ObservationDiff {
  new: EvidenceEvent[];
  resolved: EvidenceEvent[];
  unchanged: EvidenceEvent[];
}

function eventKey(event: EvidenceEvent): string {
  const key = `${event.eventType}|${event.fromRevisionId}|${event.toRevisionId}|${event.section}`;
  // One revision can be hidden more than once, its text one day and its summary another.
  return event.eventType === "revision_hidden" ? `${key}|${event.timestamp}` : key;
}

/**
 * Which events of the current observation are new, which of the prior are gone, and which are in
 * both, matched by event type, revision IDs and section, and for a hiding also by its time.
 */
export function diffObservations(prior: EvidenceEvent[], current: EvidenceEvent[]): ObservationDiff {
  const priorKeys = new Set(prior.map(eventKey));
  const currentKeys = new Set(current.map(eventKey));

  const newEvents = current.filter((e) => !priorKeys.has(eventKey(e)));
  const unchangedEvents = current.filter((e) => priorKeys.has(eventKey(e)));
  const resolvedEvents = prior.filter((e) => !currentKeys.has(eventKey(e)));

  return {
    new: newEvents,
    resolved: resolvedEvents,
    unchanged: unchangedEvents,
  };
}
