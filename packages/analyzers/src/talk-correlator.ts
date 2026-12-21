import type { AnalyzerConfig, EvidenceEvent, Revision } from "@refract-org/evidence-graph";
import { redactEditorIdentity } from "@refract-org/evidence-graph";

const DEFAULT_WINDOW_BEFORE_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_WINDOW_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

export type TalkCorrelationOptions = AnalyzerConfig["talkCorrelation"];

/**
 * A talk_page_correlated event for each article revision with talk-page edits inside the window
 * around it (AnalyzerConfig.talkCorrelation).
 */
export function correlateTalkRevisions(
  articleRevs: Revision[],
  talkRevs: Revision[],
  options?: AnalyzerConfig["talkCorrelation"],
): EvidenceEvent[] {
  const windowBefore = options?.windowBeforeMs ?? DEFAULT_WINDOW_BEFORE_MS;
  const windowAfter = options?.windowAfterMs ?? DEFAULT_WINDOW_AFTER_MS;
  const events: EvidenceEvent[] = [];

  if (articleRevs.length === 0 || talkRevs.length === 0) return events;

  const sortedTalk = [...talkRevs].map((r) => ({ r, ts: new Date(r.timestamp).getTime() }));
  sortedTalk.sort((a, b) => a.ts - b.ts);

  const articleTimes = articleRevs.map((r) => new Date(r.timestamp).getTime());

  for (let a = 0; a < articleRevs.length; a++) {
    const article = articleRevs[a];
    const articleTime = articleTimes[a];
    const windowStart = articleTime - windowBefore;
    const windowEnd = articleTime + windowAfter;

    // Binary search for the first talk revision with ts >= articleTime.
    // The closest talk revision in [windowStart, windowEnd] is either at `lo` or `lo - 1`
    // (tie-breaking toward the earlier revision to match `delta < closestDelta`).
    let lo = 0;
    let hi = sortedTalk.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (sortedTalk[mid].ts < articleTime) lo = mid + 1;
      else hi = mid;
    }

    let closest: Revision | null = null;
    let closestDelta = Infinity;

    if (lo > 0) {
      // Walk back to the first revision with the same timestamp as sortedTalk[lo - 1]
      // so tie-breaking matches an ascending scan.
      let left = lo - 1;
      const leftTs = sortedTalk[left].ts;
      if (leftTs >= windowStart && leftTs <= windowEnd) {
        while (left > 0 && sortedTalk[left - 1].ts === leftTs) left--;
        closestDelta = articleTime - leftTs;
        closest = sortedTalk[left].r;
      }
    }

    if (lo < sortedTalk.length) {
      const rightTs = sortedTalk[lo].ts;
      if (rightTs >= windowStart && rightTs <= windowEnd) {
        const delta = rightTs - articleTime;
        if (delta < closestDelta) {
          closestDelta = delta;
          closest = sortedTalk[lo].r;
        }
      }
    }

    if (closest) {
      const deltaHours = Math.round((closestDelta / (1000 * 60 * 60)) * 10) / 10;
      events.push({
        eventType: "talk_page_correlated",
        fromRevisionId: article.revId,
        toRevisionId: closest.revId,
        section: "",
        before: "",
        after: "",
        deterministicFacts: [
          {
            fact: "talk_page_correlated",
            detail: `time_delta_hours=${deltaHours} talk_comment=${redactEditorIdentity(closest.comment).slice(0, 200)}`,
          },
        ],
        layer: "observed",
        timestamp: closest.timestamp,
      });
    }
  }

  return events;
}
