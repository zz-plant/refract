---
title: "Tutorial: Custom eval ground truth labels"
description: "Define your own ground truth labels, run Refract's evaluation harness against them, and interpret precision, recall, and F1 scores per analyzer. Extend the…"
---

## Goal

Define your own ground truth labels, run Refract's evaluation harness against them,
and interpret precision, recall, and F1 scores per analyzer. Extend the eval beyond
the built-in benchmark pages.

## How the eval works

The eval package compares Refract's pipeline output against independently verified
outcome labels — human-labeled ground truth about what actually happened on a page
at a specific time. Labels are stored separately from pipeline output. The pipeline
never modifies them.

Each label specifies:
- Which event types should appear on the page at a given time
- What section they should appear in (optional)
- The source of the ground truth (talk page consensus, RFC closure, ArbCom decision)

## Step 1: Create a ground truth labels file

Create a JSON file with your labels. Each label describes one known outcome:

```json
[
  {
    "id": "covid-pandemic-lead-sentence-rfc",
    "source": "rfc_closure",
    "pageTitle": "COVID-19 pandemic",
    "description": "RFC closed with consensus to remove a sentence about xenophobia and discrimination from the lead",
    "observedAt": "2021-02-13T16:52:00Z",
    "resolution": "delete",
    "referenceUrl": "https://en.wikipedia.org/w/index.php?title=Talk:COVID-19_pandemic/Archive_42&oldid=1023234459#RfC:_Should_the_sentence_on_xenophobia_in_the_lead_be_removed?",
    "expectedEventTypes": ["sentence_removed"],
    "expectedSection": "(lead)"
  },
  {
    "id": "arnold-conjecture-merge",
    "source": "talk_page_consensus",
    "pageTitle": "Arnold conjecture",
    "description": "Proposal to merge the article on the Arnold–Givental conjecture into this one closed as merge, with no objections",
    "observedAt": "2024-06-21T11:52:00Z",
    "resolution": "merge",
    "referenceUrl": "https://en.wikipedia.org/w/index.php?title=Talk:Arnold_conjecture&oldid=1230213713#Merge_proposal:_merge_Arnold%E2%80%93Givental_conjecture_into_this_article",
    "expectedEventTypes": ["section_reorganized", "sentence_first_seen"],
    "expectedSection": "Arnold–Givental conjecture"
  },
  {
    "id": "einstein-semi-protection",
    "source": "page_protection",
    "pageTitle": "Albert Einstein",
    "description": "Article was semi-protected indefinitely; the log gives vandalism as the reason",
    "observedAt": "2009-06-10T08:34:30Z",
    "resolution": "other",
    "referenceUrl": "https://en.wikipedia.org/w/index.php?title=Special:Log&logid=22873926",
    "expectedEventTypes": ["protection_changed"]
  }
]
```

Each label requires:
- `id`: unique identifier
- `source`: one of `talk_page_consensus`, `rfc_closure`, `arbcom_decision`, `page_protection`
- `pageTitle`: exact Wikipedia page title
- `expectedEventTypes`: which event types the pipeline should detect
- `referenceUrl`: a link to a fixed revision (`oldid=`) or a log entry (`logid=`), so what it says can't change

## Step 2: Run the eval with custom labels

```bash
refract eval --ground-truth my-labels.json
```

Refract loads the labels, analyzes each label's page at detailed depth, and compares
the events against your ground truth. It analyzes the page's whole history, so a
long page takes a long time. The output has this shape (the counts here are
illustrative):

```
Loaded 3 ground truth labels from my-labels.json
[covid-pandemic-lead-sentence-rfc] RFC closed with consensus to remove a sentence about xenophobia and discrimination from the lead...
  Fetched 48120 events for "COVID-19 pandemic".
[arnold-conjecture-merge] Proposal to merge the article on the Arnold–Givental conjecture into this one closed as merge, with no objections...
  Fetched 310 events for "Arnold conjecture".
[einstein-semi-protection] Article was semi-protected indefinitely; the log gives vandalism as the reason...
  Fetched 39875 events for "Albert Einstein".

=== L3 Ground Truth Validation ===
  [PASS] covid-pandemic-lead-sentence-rfc: prec=1.00 recall=1.00 matched=412
  [PASS] arnold-conjecture-merge: prec=1.00 recall=1.00 matched=9
  [PASS] einstein-semi-protection: prec=1.00 recall=1.00 matched=34

  Total: 3/3 passed (0 failed)
  Avg precision: 100.0%
  Avg recall: 100.0%
```

## Step 3: Interpret the results

A label passes when at least one event has an expected type (and the expected
section, if the label names one). `matched` counts those events. `prec` is the
share of the label's expected event types that appeared at least once. `recall`
is 1.00 for a pass and 0.00 for a fail.

| Outcome | What it means |
|---|---|
| **PASS, prec=1.00** | Every expected event type appeared at least once. |
| **PASS, prec<1.00** | Some expected event types appeared and others did not. The second label above would get 0.50 if `section_reorganized` appeared and `sentence_first_seen` did not. Check whether the missing type is one the pipeline emits for that page. |
| **FAIL (prec=0.00, recall=0.00)** | No event had an expected type in the expected section. The analyzer may not cover this scenario, or the section name does not match. |

The check does not use `observedAt`: an expected event anywhere in the page's
history counts.

## Step 4: Diagnose misses

When an outcome fails, investigate the missed events:

1. Run the same page manually over the revisions around the `observedAt` timestamp: `refract analyze "Page" --from <revId> --to <revId> --json`
2. Check which event types that range produces
3. Verify the `expectedEventTypes` match what the analyzer produces
4. If the `expectedSection` is specified, check that the event fired in that section

The eval shows *what* was missed. To find out *why*, use the manual analysis.

## Step 5: Contribute labels back

If you've curated labels for notable Wikipedia events, consider contributing them to
the built-in `GROUND_TRUTH_LABELS` in `packages/eval/src/ground-truth.ts`. Each label
is a coded observation of a real editorial process outcome. The more labels the eval
has, the better it measures analyzer accuracy across diverse scenarios.

Format for contribution:
- `id`: descriptive kebab-case (`mozart-infobox-rfc`)
- `referenceUrl`: must open a fixed revision of the discussion (`oldid=`) or one log entry (`logid=`), which you have read
- `source`: must be one of the 4 supported types
- `expectedEventTypes`: must be members of the current `EventType` union

## Next steps

- [Evaluation harness reference](../eval.md) — full eval API and benchmark pages
- [Schema reference](../schema.md) — all event types
- [Build a custom analyzer](custom-analyzer.md) — add new event types and test them
