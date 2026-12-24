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
  const priorKeys = new Set<string>();
  const priorKeyList = new Array<string>(prior.length);
  for (let i = 0; i < prior.length; i++) {
    const k = eventKey(prior[i]);
    priorKeyList[i] = k;
    priorKeys.add(k);
  }

  const currentKeys = new Set<string>();
  const newEvents: EvidenceEvent[] = [];
  const unchangedEvents: EvidenceEvent[] = [];
  for (let i = 0; i < current.length; i++) {
    const e = current[i];
    const k = eventKey(e);
    currentKeys.add(k);
    if (priorKeys.has(k)) unchangedEvents.push(e);
    else newEvents.push(e);
  }

  const resolvedEvents: EvidenceEvent[] = [];
  for (let i = 0; i < prior.length; i++) {
    if (!currentKeys.has(priorKeyList[i])) resolvedEvents.push(prior[i]);
  }

  return {
    new: newEvents,
    resolved: resolvedEvents,
    unchanged: unchangedEvents,
  };
}
