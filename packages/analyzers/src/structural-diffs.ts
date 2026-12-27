import type { DeterministicFact, EvidenceEvent, EvidenceLayer, Revision, Section } from "@refract-org/evidence-graph";
import { diffCategories, extractCategories } from "./category-tracker.js";
import {
  type CitationAnchors,
  citationDomain,
  citationKey,
  citationTracker,
  extractCitationAnchors,
  normalizeAnchor,
} from "./citation-tracker.js";
import type { CitationChange, CitationRef, Template } from "./index.js";
import { sectionDiffer } from "./section-differ.js";
import { templateTracker } from "./template-tracker.js";
import { diffWikilinks, extractWikilinks } from "./wikilink-extractor.js";

/** What the per-pair diffs read from one revision's wikitext. */
export interface ParsedContent {
  sections: Section[];
  citations: CitationRef[];
  wikilinks: string[];
  categories: string[];
  templates: Template[];
}

/** Extract the sections, citations, wikilinks, categories and templates the diffs compare. */
export function parseContent(wikitext: string, options?: { byteOffsets?: boolean }): ParsedContent {
  return {
    sections: sectionDiffer.extractSections(wikitext, options),
    citations: citationTracker.extractCitations(wikitext),
    wikilinks: extractWikilinks(wikitext),
    categories: extractCategories(wikitext),
    templates: templateTracker.extractTemplates(wikitext),
  };
}

/**
 * The section whose text contains `raw`: its title, `(lead)` for the lead, and
 * `body` when no section holds it. A reference repeated verbatim in several
 * sections is placed in the first.
 */
export function sectionContaining(sections: Section[], raw: string | undefined): string {
  if (!raw) return "body";
  const holder = sections.find((s) => s.content.includes(raw));
  return holder ? holder.title || "(lead)" : "body";
}

/** At most this many anchors are listed on one citation event; a much-reused named reference would list dozens. */
const MAX_ANCHOR_FACTS = 5;

/**
 * What a citation event says about the source and the prose it supports.
 *
 * `citation_source` names the cited URL's domain and the URL. Each
 * `citation_anchor` is a passage the reference follows: in the later revision
 * for an added or replaced reference, in the earlier one for a removed one.
 * On a removed reference, `citation_anchor_status` says how many of those
 * passages are still in the later revision's prose (`kept`) and how many of
 * those no other reference follows any more (`unsourced`): a passage that
 * outlived its citation. Anchor text is left out at brief depth; the counts
 * are not.
 */
function citationFacts(
  cit: CitationChange,
  before: Revision,
  after: Revision,
  getAnchors: (rev: Revision) => CitationAnchors,
  isBrief: boolean,
): DeterministicFact[] {
  const facts: DeterministicFact[] = [];
  const ref = cit.type === "removed" ? cit.before : cit.after;
  if (!ref) return facts;
  const domain = citationDomain(ref.url);
  if (ref.url) facts.push({ fact: "citation_source", detail: `domain=${domain ?? "unknown"} url=${ref.url}` });

  const own = getAnchors(cit.type === "removed" ? before : after);
  const anchors = own.byKey.get(citationKey(ref)) ?? [];
  if (!isBrief) {
    for (const anchor of anchors.slice(0, MAX_ANCHOR_FACTS)) facts.push({ fact: "citation_anchor", detail: anchor });
    if (anchors.length > MAX_ANCHOR_FACTS)
      facts.push({ fact: "citation_anchors_omitted", detail: String(anchors.length - MAX_ANCHOR_FACTS) });
  }

  if (cit.type === "removed") {
    const later = getAnchors(after);
    let kept = 0;
    let unsourced = 0;
    for (const anchor of anchors) {
      const normalized = own.normalizedByAnchor?.get(anchor) ?? normalizeAnchor(anchor);
      if (!later.normalizedProse.includes(normalized)) continue;
      kept++;
      if ((later.citationsPerAnchor.get(normalized) ?? 0) === 0) unsourced++;
    }
    facts.push({
      fact: "citation_anchor_status",
      detail: `anchors=${anchors.length} kept=${kept} unsourced=${unsourced}`,
    });
  }
  return facts;
}

/** Diff sections, citations, wikilinks, categories, and lead structure between two revisions. */
export function computeStructuralDiffs(
  before: Revision,
  after: Revision,
  beforeParsed: ParsedContent,
  afterParsed: ParsedContent,
  isBrief: boolean,
  extraFacts: DeterministicFact[],
  sectionOptions?: { renameDetection?: "exact" | "similarity" | "none"; similarityThreshold?: number },
  getAnchors: (rev: Revision) => CitationAnchors = (rev) => extractCitationAnchors(rev.content),
): EvidenceEvent[] {
  const events: EvidenceEvent[] = [];

  const sectionChanges = sectionDiffer.diffSections(beforeParsed.sections, afterParsed.sections, sectionOptions);
  const citationChanges = citationTracker.diffCitations(beforeParsed.citations, afterParsed.citations);
  const wikilinkChanges = diffWikilinks(beforeParsed.wikilinks, afterParsed.wikilinks);
  const categoryChanges = diffCategories(beforeParsed.categories, afterParsed.categories);

  for (const cit of citationChanges) {
    if (cit.type === "unchanged") continue;
    const layer: EvidenceLayer = "observed";
    // Where the reference sits: in the later revision for one added or
    // replaced, in the earlier one for one removed.
    const section =
      cit.type === "removed"
        ? sectionContaining(beforeParsed.sections, cit.before?.raw)
        : sectionContaining(afterParsed.sections, cit.after?.raw);
    events.push({
      eventType:
        cit.type === "added" ? "citation_added" : cit.type === "removed" ? "citation_removed" : "citation_replaced",
      fromRevisionId: before.revId,
      toRevisionId: after.revId,
      section,
      before: isBrief ? "" : (cit.before?.raw ?? ""),
      after: isBrief ? "" : (cit.after?.raw ?? ""),
      deterministicFacts: [
        { fact: "citation_changed", detail: `type=${cit.type}` },
        ...citationFacts(cit, before, after, getAnchors, isBrief),
        ...extraFacts,
      ],
      layer,
      timestamp: after.timestamp,
    });
  }

  for (const link of wikilinkChanges.added) {
    events.push({
      eventType: "wikilink_added",
      fromRevisionId: before.revId,
      toRevisionId: after.revId,
      section: "body",
      before: "",
      after: isBrief ? "" : link,
      deterministicFacts: [{ fact: "wikilink_added", detail: `target=${link}` }, ...extraFacts],
      layer: "observed",
      timestamp: after.timestamp,
    });
  }

  for (const link of wikilinkChanges.removed) {
    events.push({
      eventType: "wikilink_removed",
      fromRevisionId: before.revId,
      toRevisionId: after.revId,
      section: "body",
      before: isBrief ? "" : link,
      after: "",
      deterministicFacts: [{ fact: "wikilink_removed", detail: `target=${link}` }, ...extraFacts],
      layer: "observed",
      timestamp: after.timestamp,
    });
  }

  for (const cat of categoryChanges.added) {
    events.push({
      eventType: "category_added",
      fromRevisionId: before.revId,
      toRevisionId: after.revId,
      section: "",
      before: "",
      after: isBrief ? "" : cat,
      deterministicFacts: [{ fact: "category_added", detail: `category=${cat}` }, ...extraFacts],
      layer: "observed",
      timestamp: after.timestamp,
    });
  }

  for (const cat of categoryChanges.removed) {
    events.push({
      eventType: "category_removed",
      fromRevisionId: before.revId,
      toRevisionId: after.revId,
      section: "",
      before: isBrief ? "" : cat,
      after: "",
      deterministicFacts: [{ fact: "category_removed", detail: `category=${cat}` }, ...extraFacts],
      layer: "observed",
      timestamp: after.timestamp,
    });
  }

  for (const sc of sectionChanges) {
    if (sc.changeType === "unchanged") continue;
    events.push({
      eventType: "section_reorganized",
      fromRevisionId: before.revId,
      toRevisionId: after.revId,
      section: sc.section,
      before: isBrief ? "" : (sc.fromContent ?? ""),
      after: isBrief ? "" : (sc.toContent ?? ""),
      deterministicFacts: [
        {
          fact: "section_changed",
          detail: sc.fromSection ? `change=${sc.changeType} from=${sc.fromSection}` : `change=${sc.changeType}`,
        },
        ...extraFacts,
      ],
      layer: "observed",
      timestamp: after.timestamp,
    });
  }

  const leadChange = sectionChanges.find((sc) => sc.section === "(lead)" && sc.changeType === "modified");
  if (leadChange) {
    const fromLen = leadChange.fromContent?.length ?? 0;
    const toLen = leadChange.toContent?.length ?? 0;
    const contentMovedOut = fromLen > toLen && toLen < fromLen * 0.5;
    const contentMovedIn = toLen > fromLen && fromLen < toLen * 0.5;

    if (contentMovedOut) {
      const targetSection = sectionChanges.find(
        (sc) => sc.section !== "(lead)" && (sc.changeType === "added" || sc.changeType === "modified"),
      );
      if (targetSection) {
        events.push({
          eventType: "lead_demotion",
          fromRevisionId: before.revId,
          toRevisionId: after.revId,
          section: targetSection.section,
          before: isBrief ? "" : (leadChange.fromContent ?? ""),
          after: isBrief ? "" : (leadChange.toContent ?? ""),
          deterministicFacts: [
            { fact: "lead_content_moved", detail: `from=lead to=${targetSection.section}` },
            ...extraFacts,
          ],
          layer: "observed",
          timestamp: after.timestamp,
        });
      }
    } else if (contentMovedIn) {
      const sourceSection = sectionChanges.find(
        (sc) => sc.section !== "(lead)" && (sc.changeType === "removed" || sc.changeType === "modified"),
      );
      if (sourceSection) {
        events.push({
          eventType: "lead_promotion",
          fromRevisionId: before.revId,
          toRevisionId: after.revId,
          section: sourceSection.section,
          before: isBrief ? "" : (leadChange.fromContent ?? ""),
          after: isBrief ? "" : (leadChange.toContent ?? ""),
          deterministicFacts: [
            { fact: "lead_content_moved", detail: `from=${sourceSection.section} to=lead` },
            ...extraFacts,
          ],
          layer: "observed",
          timestamp: after.timestamp,
        });
      }
    }
  }

  return events;
}
