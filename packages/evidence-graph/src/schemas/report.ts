// Report — the assembled output of the provenance engine

import type { ClaimState } from "./claim.js";
import type { EvidenceLayer, SourceAttribution } from "./evidence.js";

export type ReportLayerLabel = EvidenceLayer;

export type ExportFormat = "json" | "pdf" | "csv" | "html" | "ndjson" | "parquet";

export type Depth = "brief" | "detailed" | "forensic";

export interface ReportLayer {
  label: ReportLayerLabel;
  description: string;
  events: number;
  reproducible: boolean;
}

export interface Report {
  pageTitle: string;
  pageId: number;
  analyzedRevisionRange: { from: number; to: number };
  generatedAt: string; // ISO 8601
  depth: Depth;
  layers: ReportLayer[];
  timeline: PageTimeline;
  claims: string[]; // Claim IDs
  sources: string[]; // Source IDs
  policySignals: PolicySignal[];
  caveats: string[];
  phase: string;
  /** Where the page's text came from and its license, when known. */
  attribution?: SourceAttribution;
}

export interface PageTimeline {
  totalRevisions: number;
  analyzedRevisions: number;
  dateRange: { start: string; end: string };
  events: TimelineEvent[];
}

export interface TimelineEvent {
  revisionId: number;
  timestamp: string;
  eventType: string;
  summary: string;
  layer: ReportLayerLabel;
}

export interface PolicySignal {
  dimension: string; // e.g., "verifiability", "npov", "blp", "due_weight"
  signal: string; // e.g., "citation_needed_template_added", "blp_template_active"
  firstSeenRevisionId: number;
  lastSeenRevisionId?: number;
  active: boolean;
}

export interface ClaimLedgerEntry {
  observedAt: string;
  revisionRange: { from: number; to: number };
  state: ClaimState;
  eventCount: number;
  eventIds: string[];
  merkleProof?: string;
}

export interface ClaimLedger {
  claimId: string;
  text: string;
  firstSeenAt: string;
  lastSeenAt: string;
  currentState: ClaimState;
  history: ClaimLedgerEntry[];
}

export interface ObservationReport {
  pageTitle: string;
  pageId: number;
  observedAt: string;
  revisionRange: { from: number; to: number };
  claims: Record<string, ClaimLedger>;
  eventCount: number;
  uniqueEditorCount: number;
  merkleRoot: string;
  analyzerVersion: string;
  /** Where the claims' text came from and its license, when known. */
  attribution?: SourceAttribution;
}
