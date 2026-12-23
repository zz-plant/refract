import type { EvidenceEvent, SourceAttribution } from "@refract-org/evidence-graph";
import { sourceAttribution } from "@refract-org/ingestion";
import type { RevisionSourceSpec } from "./commands/revision-source.js";

/**
 * The credit for text read from `pageTitle`. Undefined for a Git repository or a directory of copies:
 * those are the operator's own documents, and no wiki stands behind them.
 */
export function attributionFor(
  pageTitle: string,
  apiUrl?: string,
  source?: RevisionSourceSpec,
): SourceAttribution | undefined {
  if (source?.kind === "git" || source?.kind === "snapshots") return undefined;
  // A dump names no wiki that Refract reads, so its links and license are known only from --api.
  if (source?.kind === "dump") return sourceAttribution(pageTitle, apiUrl ?? null);
  if (source?.kind === "wayback" && /^https?:\/\//i.test(pageTitle)) {
    return {
      pageTitle,
      url: pageTitle,
      notice: `Excerpts from the Internet Archive's snapshots of ${pageTitle}. Its license is not known to Refract; check the page's terms before reuse.`,
    };
  }
  return sourceAttribution(pageTitle, apiUrl);
}

/** The event with its credit, for output where each event can be separated from the rest. */
export function withAttribution<T extends EvidenceEvent>(event: T, attribution: SourceAttribution | undefined): T {
  return attribution ? { ...event, attribution } : event;
}

/** The credit as lines of text, for output people read. Empty when there is none to give. */
export function attributionLines(attribution: SourceAttribution | undefined): string[] {
  if (!attribution) return [];
  return [
    `Source: ${attribution.notice}`,
    ...(attribution.url ? [`  Page:    ${attribution.url}`] : []),
    ...(attribution.historyUrl ? [`  History: ${attribution.historyUrl}`] : []),
    ...(attribution.licenseUrl ? [`  License: ${attribution.licenseUrl}`] : []),
  ];
}
