import type { Revision, Section, SectionChange } from "@refract-org/evidence-graph";

export interface SectionDiffer {
  /** Extract sections. Pass `{ byteOffsets: false }` to skip the UTF-8 byte-offset pass when only titles/content are needed. */
  extractSections(wikitext: string, options?: { byteOffsets?: boolean }): Section[];
  diffSections(
    before: Section[],
    after: Section[],
    options?: { renameDetection?: "exact" | "similarity" | "none"; similarityThreshold?: number },
  ): SectionChange[];
}

export interface CitationTracker {
  extractCitations(wikitext: string): CitationRef[];
  diffCitations(before: CitationRef[], after: CitationRef[]): CitationChange[];
}

export interface CitationRef {
  url?: string;
  title?: string;
  refName?: string;
  raw: string;
}

export interface CitationChange {
  type: "added" | "removed" | "replaced" | "unchanged";
  before?: CitationRef;
  after?: CitationRef;
}

export interface RevertDetector {
  isRevert(comment: string, options?: { patterns?: RegExp[] }): boolean;
  detectRevertChain(revisions: Revision[], options?: { patterns?: RegExp[] }): RevertChain[];
}

export interface RevertChain {
  startRevisionId: number;
  endRevisionId: number;
  /**
   * The revision whose text the chain's first revert put back: found by
   * identical text, or named by a "restored revision N" summary. Absent when
   * neither says, as when a rollback summary names only an editor.
   */
  revertedToRevisionId?: number;
  /** The revision an "Undid revision N" summary names as taken away. */
  undoneRevisionId?: number;
  /** How many reverting revisions the chain holds. */
  participants: number;
}

export interface TemplateTracker {
  extractTemplates(wikitext: string): Template[];
  diffTemplates(before: Template[], after: Template[]): TemplateChange[];
}

export interface Template {
  name: string; // e.g., "Citation needed", "NPOV", "BLP"
  type: TemplateType;
  params?: Record<string, string>;
}

export type TemplateType = "citation" | "neutrality" | "blp" | "dispute" | "cleanup" | "protection" | "other";

export interface TemplateChange {
  type: "added" | "removed" | "unchanged";
  template: Template;
}

// Defined in evidence-graph so ingestion can use it too; re-exported here, where it was first published.
export { redactEditorIdentity } from "@refract-org/evidence-graph";
export type {
  DriftRateInput,
  MarkerDetectionResult,
  ObjectionClassification,
  TerminalState,
  TerminalStateInput,
} from "./categorization-drift.js";
export {
  classifyObjection,
  classifyTerminalState,
  computeDriftRate,
  detectMarkers,
  detectOperationalMarkers,
  detectStructuralMarkers,
  isDriftTerminal,
  OPERATIONAL_MARKERS,
  STRUCTURAL_MARKERS,
} from "./categorization-drift.js";
export { buildCategoryEvents, diffCategories, extractCategories } from "./category-tracker.js";
export {
  analyzeCitationNetwork,
  buildSourceId,
  buildSourceLineage,
  type CitationAnchors,
  type CitationNetworkAnalysis,
  citationDomain,
  citationKey,
  citationTracker,
  classifyCitationAuthority,
  classifyCitationSource,
  countCitations,
  countCitationsByKind,
  extractCitationAnchors,
  extractCitationIdentifiers,
  matchShortFootnotes,
  normalizeAnchor,
} from "./citation-tracker.js";
export type {
  ClaimHistoryOptions,
  ClaimHistoryResult,
  ClaimHistoryVariant,
  ClaimTransition,
  LocatedTransition,
  TransitionLocator,
} from "./claim-history.js";
export { claimHistory, findPassageMatch, locateTransitions, nearestPassage } from "./claim-history.js";
export type {
  ConstitutionalDriftInput,
  ConstitutionalDriftResult,
  RevisionMetadata,
} from "./constitutional-drift.js";
export {
  computeBotShare,
  computeConstitutionalDriftWindow,
  computeProtectedEditShare,
  computeRevertAsymmetry,
  isBot,
  isBotByHeuristic,
  rightsLevel,
} from "./constitutional-drift.js";
export type { EditClusterOptions } from "./edit-cluster-detector.js";
export { detectEditClusters } from "./edit-cluster-detector.js";
export { detectEditorialSignals } from "./editorial-signals.js";
export {
  annotateActorCohorts,
  annotateEvents,
  buildActorSessionPseudonyms,
  createActorCohortAnnotator,
} from "./event-annotations.js";
export type { HeuristicKind, HeuristicOptions, UserMetadata } from "./heuristic-classifier.js";
export { classifyHeuristic } from "./heuristic-classifier.js";
export type { RevisionHidingOptions, VisibilityLogRecord } from "./hidden-revisions.js";
export { buildRevisionHiddenEvents, revisionsWithHiddenText } from "./hidden-revisions.js";
export type { PresenceState, PresenceStretch, SurvivalCurve, SurvivalItem } from "./lifespans.js";
export { presenceStretches, survivalCurve } from "./lifespans.js";
export type { BatchFetcher, FirstChangeOptions, LocateChangeOptions, LocatedChange } from "./locate-change.js";
export { locateChange, locateFirstChange } from "./locate-change.js";
export type { ObservationDiff } from "./observation-differ.js";
export { diffObservations } from "./observation-differ.js";
export type { OpeningDefinition, OpeningLanguage } from "./opening-readers.js";
export {
  hasOpeningReader,
  OPENING_HEAD_CHARACTERS,
  OPENING_LANGUAGES,
  openingDefinition,
  readOpeningSentence,
  resolveConversionMarkup,
  sameCharacterPairs,
  unspacedLanguage,
  withoutFileEmbeds,
} from "./opening-readers.js";
export type { PageBlameOptions, PageBlameResult, SentenceBlame } from "./page-blame.js";
export { blamePage } from "./page-blame.js";
export {
  buildPageMoveEvents,
  mergePageMoves,
  type PageMoveRecord,
  pageMovesFromEditSummaries,
  windowPageMoves,
} from "./page-move-detector.js";
export type {
  PhraseHistory,
  PhraseHistoryOptions,
  PhraseRevision,
  PhraseSighting,
  PhraseStretch,
  SectionFetcher,
} from "./phrase-history.js";
export { phraseHistory } from "./phrase-history.js";
export type {
  PropagationOptions,
  TextBorrowingSpan,
  TextPropagationResult,
} from "./propagation-detector.js";
export { detectTextPropagation } from "./propagation-detector.js";
export type { ProtectionPeriod, ProtectionPeriodEntry } from "./protection-periods.js";
export { protectionAt, protectionPeriods } from "./protection-periods.js";
export type { ProtectionChange, ProtectionLogRecord, ProtectionTracker } from "./protection-tracker.js";
export { protectionTracker } from "./protection-tracker.js";
export { findIdentityReverts, revertDetector } from "./revert-detector.js";
export type {
  RevisionEventDepth,
  RevisionEventOptions,
  RevisionEventStepper,
  RevisionStreamCheckpoint,
  RevisionStreamOptions,
} from "./revision-events.js";
export { buildRevisionEvents, createRevisionEventStepper, streamRevisionEvents } from "./revision-events.js";
export type { SectionEvent, SectionLineage } from "./section-differ.js";
export { buildSectionLineage, sectionDiffer } from "./section-differ.js";
export type { SemanticEnrichmentResult } from "./semantic-enrichment.js";
export {
  buildSemanticEnrichmentProvenance,
  computeCertaintyProfile,
  computeContentChange,
  computeDirectionSignal,
  computeEditMagnitude,
  computeSourceSnapshotHash,
  enrichEvidenceEvent,
  extractKeyTerms,
  extractQuantitativeFindings,
} from "./semantic-enrichment.js";
export type { CitedSource, CitedSourceKind, SentenceCitations } from "./sentence-citations.js";
export { sentenceCitations } from "./sentence-citations.js";
export { wordOverlapRatio } from "./sentence-diff.js";
export type { EditStretch, SlotChange, SlotEdit, SlotRead, SlotRevision } from "./slot-edits.js";
export { editStretches, slotEdits, undoneSlotChanges } from "./slot-edits.js";
export type {
  DatedSnapshot,
  SnapshotAtOptions,
  SnapshotFetchers,
  SnapshotRevision,
  SnapshotScope,
} from "./snapshot-at.js";
export { snapshotAt } from "./snapshot-at.js";
export { computeStructuralDiffs, type ParsedContent, parseContent } from "./structural-diffs.js";
export type { ExtractedTable, TableChange } from "./table-differ.js";
export { diffTables, extractTables } from "./table-differ.js";
export type { TalkActivityOptions, TalkActivityResult } from "./talk-activity-detector.js";
export { detectTalkActivitySpikes } from "./talk-activity-detector.js";
export type { ClosingBox, ClosingExcerpt, ClosingExcerptOptions } from "./talk-closes.js";
export {
  closingBox,
  closingExcerpt,
  openingQuestion,
  signatureDate,
  talkSection,
  withoutSignature,
} from "./talk-closes.js";
export type { TalkCorrelationOptions } from "./talk-correlator.js";
export { correlateTalkRevisions } from "./talk-correlator.js";
export type { TalkEdit, TalkEditMetadata, TalkSectionActivity, TalkWindow } from "./talk-edits.js";
export { talkActivityAround, talkEdits } from "./talk-edits.js";
export type {
  CloseOutcome,
  ProcessEdit,
  ProcessSpan,
  ProcessSpanOptions,
  SummaryProcesses,
  TalkProcessKind,
} from "./talk-processes.js";
export { parseCloseOutcome, summaryProcesses, talkProcesses } from "./talk-processes.js";
export type { TalkReply, TalkThread, TalkThreadChange } from "./talk-section-parser.js";
export { buildTalkThreadEvents, diffTalkThreads, parseTalkThreads } from "./talk-section-parser.js";
export type { ParamChange, TemplateInstance } from "./template-tracker.js";
export {
  buildParamChangeEvents,
  diffAllTemplateParams,
  diffTemplateParams,
  extractAllTemplates,
  templateTracker,
} from "./template-tracker.js";
export type { DiffPart, Recurrence, Rewording, SentenceChange } from "./text-compare.js";
export {
  changedSpan,
  contentWordOverlap,
  diceCoefficient,
  pairRewordings,
  recurrences,
  sentenceDiff,
  splitSentences,
  wordDiff,
} from "./text-compare.js";
export { buildWikilinkEvents, diffWikilinks, extractWikilinks } from "./wikilink-extractor.js";
export type { HeadingPosition, StrippedSection } from "./wikitext-parser.js";
export {
  buildSectionCharMap,
  countKeywordMentions,
  deriveSectionHeading,
  extractAnchorSnippet,
  extractHeadingMap,
  findSectionForText,
  sanitizeWikitext,
  stripLead,
  stripSection,
  stripWikitext,
  stripWikitextSections,
} from "./wikitext-parser.js";
export type { DefinitionOpening, DefinitionOptions, WordingLanguage } from "./wording.js";
export {
  contentWords,
  DEFINITION_COPULAS,
  DEFINITION_OPENINGS,
  definitionalSentence,
  definitionHead,
  leadParagraphs,
  sameWording,
} from "./wording.js";
export type { ClosestText, ClosestTextOptions, DroppedTerm, TermLag, WordingRow } from "./wording-lag.js";
export { closestText, daysSinceDay, droppedTerms, termLag } from "./wording-lag.js";
export type { WordingRun } from "./wording-runs.js";
export { wordingRuns } from "./wording-runs.js";
