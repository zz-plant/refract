import type { OutcomeLabel } from "./index.js";

/**
 * Decisions people made in public, each read at its source. `referenceUrl` opens a fixed revision of the
 * discussion or a single log entry, so what it says can't change; `observedAt` is when the discussion
 * was closed or the entry logged. The event types are the ones the decision itself calls for.
 */
export const GROUND_TRUTH_LABELS: OutcomeLabel[] = [
  {
    id: "mozart-infobox-rfc",
    source: "rfc_closure",
    pageTitle: "Wolfgang Amadeus Mozart",
    description: "RFC on whether the article should have an infobox closed with consensus to include one",
    observedAt: "2023-03-30T09:24:00Z",
    resolution: "other",
    referenceUrl:
      "https://en.wikipedia.org/w/index.php?title=Talk:Wolfgang_Amadeus_Mozart&oldid=1147340491#Mozart_Infobox_RFC",
    expectedEventTypes: ["template_added"],
  },
  {
    // The sentence was replaced on 9 February 2021, while the RFC was still open.
    id: "covid-pandemic-lead-sentence-rfc",
    source: "rfc_closure",
    pageTitle: "COVID-19 pandemic",
    description: "RFC closed with consensus to remove a sentence about xenophobia and discrimination from the lead",
    observedAt: "2021-02-13T16:52:00Z",
    resolution: "delete",
    referenceUrl:
      "https://en.wikipedia.org/w/index.php?title=Talk:COVID-19_pandemic/Archive_42&oldid=1023234459#RfC:_Should_the_sentence_on_xenophobia_in_the_lead_be_removed?",
    expectedEventTypes: ["sentence_removed"],
    expectedSection: "(lead)",
  },
  {
    id: "yogurt-requested-move",
    source: "talk_page_consensus",
    pageTitle: "Yogurt",
    description: "Move request closed with consensus to move the article from Yoghurt back to Yogurt",
    observedAt: "2011-12-10T21:42:00Z",
    resolution: "other",
    referenceUrl: "https://en.wikipedia.org/w/index.php?title=Talk:Yogurt&oldid=465180715#Move_page_to_yogurt",
    expectedEventTypes: ["page_moved"],
  },
  {
    id: "arnold-conjecture-merge",
    source: "talk_page_consensus",
    pageTitle: "Arnold conjecture",
    description:
      "Proposal to merge the article on the Arnold–Givental conjecture into this one closed as merge, with no objections",
    observedAt: "2024-06-21T11:52:00Z",
    resolution: "merge",
    referenceUrl:
      "https://en.wikipedia.org/w/index.php?title=Talk:Arnold_conjecture&oldid=1230213713#Merge_proposal:_merge_Arnold%E2%80%93Givental_conjecture_into_this_article",
    expectedEventTypes: ["section_reorganized", "sentence_first_seen"],
    expectedSection: "Arnold–Givental conjecture",
  },
  {
    id: "einstein-semi-protection",
    source: "page_protection",
    pageTitle: "Albert Einstein",
    description: "Article was semi-protected indefinitely; the log gives vandalism as the reason",
    observedAt: "2009-06-10T08:34:30Z",
    resolution: "other",
    referenceUrl: "https://en.wikipedia.org/w/index.php?title=Special:Log&logid=22873926",
    expectedEventTypes: ["protection_changed"],
  },
];

export function getGroundTruthForPage(pageTitle: string): OutcomeLabel[] {
  return GROUND_TRUTH_LABELS.filter((label) => label.pageTitle.toLowerCase() === pageTitle.toLowerCase());
}

export function getGroundTruthById(id: string): OutcomeLabel | undefined {
  return GROUND_TRUTH_LABELS.find((label) => label.id === id);
}
