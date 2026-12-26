---
title: "Event taxonomy"
description: "Each Refract event describes what changed at a revision boundary. Events are deterministic — the same input always produces the same output. Events chain…"
---

Each Refract event describes what changed at a revision boundary. Events are deterministic — the same input always produces the same output. Events chain into claim-state timelines across revisions — see [Temporal Model](./temporal-model.md) for how events form replayable history.

## Claim lifecycle

| Event type | Trigger | Example |
|---|---|---|
| [`sentence_first_seen`](events/sentence_first_seen.md) | New sentence text appears | A sentence about a company appears for the first time |
| [`sentence_removed`](events/sentence_removed.md) | Existing sentence deleted entirely | A controversial paragraph is removed |
| [`sentence_modified`](events/sentence_modified.md) | Same sentence text changed (similarity threshold match) | Sentence rewording detected by word-overlap ratio |
| [`sentence_reintroduced`](events/sentence_reintroduced.md) | Previously removed sentence returns | A deleted sentence is restored in a later edit |

## Citation changes

| Event type | Trigger |
|---|---|
| [`citation_added`](events/citation_added.md) | New `<ref>` tag, or new shortened-footnote template (`{{sfn}}`, `{{sfnp}}`, `{{sfnm}}`, `{{harvnb}}`, `{{harvtxt}}` and the rest of the sfn and harv families) outside a `<ref>`, added |
| [`citation_removed`](events/citation_removed.md) | Existing `<ref>` tag or shortened-footnote template removed |
| [`citation_replaced`](events/citation_replaced.md) | One citation swapped for another in the same position |

A shortened footnote is matched between revisions by its whole text, as an
unnamed `<ref>` is, so changing its page number reads as one removed and one
added. One inside a `<ref>` is that reference's text and is not a second
citation. A bibliography's `{{cite book}}` entries outside any reference are
the sources the footnotes point to, not citations, and produce no citation
events. `countCitations` counts the same way: on 2026-11-24 Anarchism's
latest revision had 14 `<ref>` tags and 210 shortened footnotes.

Citation events carry facts about the source and the passage it supports:

- **`citation_source`**, on all three when the reference names a URL:
  `domain=<host> url=<url>`. The URL is the `url=` parameter, or else the first
  bare http(s) URL in the reference.
- **`citation_anchor`**, on all three except at `brief` depth: a passage the
  reference follows, from the start of its sentence up to the reference, in the
  later revision for an added or replaced reference and the earlier one for a
  removed one. One fact per passage, at most five. A reference inside a
  template, such as an infobox, follows no passage.
- **`citation_anchor_status`**, on `citation_removed`:
  `anchors=<n> kept=<k> unsourced=<u>`. Of the `n` passages the reference
  followed, `k` are still in the later revision's prose, and `u` of those no
  other reference follows any more.

`kept` above zero is a passage that outlived its citation; `unsourced` above
zero is one left with no reference after it. Both compare exact text, so a
passage reworded in the same edit counts as not kept. Find them with:

```bash
refract export "Page" --format ndjson |
  jq -c 'select(.eventType == "citation_removed")
         | select(any(.deterministicFacts[]; .fact == "citation_anchor_status" and (.detail | test("unsourced=[1-9]"))))'
```

## Template changes

| Event type | Trigger |
|---|---|
| [`template_added`](events/template_added.md) | New `{{template}}` added (e.g., `{{citation needed}}`, `{{NPOV}}`) |
| [`template_removed`](events/template_removed.md) | Template removed |
| [`template_parameter_changed`](events/template_parameter_changed.md) | Template parameters modified (e.g., date updated on a maintenance tag) |

## Section and page structure

| Event type | Trigger |
|---|---|
| [`section_reorganized`](events/section_reorganized.md) | Sections added, removed, or reordered |
| [`lead_promotion`](events/lead_promotion.md) | Content moves from body into the lead section |
| [`lead_demotion`](events/lead_demotion.md) | Content moves from lead into the body |
| [`page_moved`](events/page_moved.md) | Page renamed. Read from the move log and from the analyzed revisions' edit summaries; see below |

MediaWiki's move log is keyed by the title a page was moved from, so asking it
about the current title lists moves away from that title and never the moves
into it: Pluto's moves back from "(134340) Pluto" and "Pluto (dwarf planet)"
are not there. Each move also leaves a null revision in the moved page's
history whose summary reads `X moved page [[A]] to [[B]]` (before 2012,
`X moved [[A]] to [[B]]`), and those summaries give the rest. A move found
both ways is reported once, as the log has it; one found only in a summary
carries `page_move_source: edit_summary` and its `toRevisionId` is the null
revision, where a logged move's is the log entry's ID. Only English summaries
are read, and only those of the analyzed revisions, so a move whose null
revision falls outside them is found only if it left the current title.
Revisions read from `--dump` now report the moves their summaries name.

## Links and categories

| Event type | Trigger |
|---|---|
| [`wikilink_added`](events/wikilink_added.md) | New `[[internal link]]` added |
| [`wikilink_removed`](events/wikilink_removed.md) | Internal link removed |
| [`category_added`](events/category_added.md) | New `[[Category:...]]` added |
| [`category_removed`](events/category_removed.md) | Category removed |

## Content conflict

| Event type | Trigger |
|---|---|
| [`revert_detected`](events/revert_detected.md) | The edit summary matches a default English or Arabic MediaWiki revert pattern (`revert…`, `undid revision`, `rvv`, `rollback`, `restore…`, `[[WP:ROLLBACK]]`, `استرجاع`, `رجوع`, `إلغاء تعديل`, `استعادة النسخة`; a bare "rv" or "undo" does not match), or the revision's text is identical to an earlier analyzed revision other than the one directly before it. Facts say which: `revert_detected` carries the summary with editor names removed (see below), `identity_revert` names the revision restored (`restores=<revId>`). A revert to a state older than every analyzed revision is found only by its summary |
| [`edit_cluster_detected`](events/edit_cluster_detected.md) | 3+ edits within a configurable time window (default: 1 hour). The fact's `detail` gives `revisions`, `editors` (a count of unique editors; no identities recorded), `window_ms` and `single_editor` |

An `edit_cluster_detected` event spans the cluster: `fromRevisionId` is its first revision and `toRevisionId` its last. `--cluster-window` sets the window in minutes. When input revisions include editor usernames, `annotateEvents` attaches run-scoped pseudonymous actor cohorts (`actorCohort`, e.g. `Actor_1`, `revertedActorPseudonym: "Actor_2"`) without emitting raw usernames or changing `eventId` hashes.

### Edit summaries carry no editor names

Edit summaries name editors: MediaWiki's own revert summary reads
"Reverted edits by [[Special:Contributions/X|X]] ([[User talk:X|talk]]) to
last revision by Y", and tools write "Revert to revision 57480834 dated … by X
using popups". Wherever summary text reaches an event (`revert_detected`'s
`after` and fact, `protection_summary`, `page_moved`'s `comment=`, and
`talk_page_correlated`'s `talk_comment=`) and in the `editSummary` of
`refract claim` and `wikidataStatementHistory` transitions, Refract replaces with `[editor]`: links to user, user talk and
contributions pages, with any interwiki prefix, under any of the names 34
Wikipedia editions give those namespaces (`[[Benutzer:X]]`, `[[UT:X]]`,
`[[Spezial:Beiträge/X]]`), including a link the 255-character summary limit cut
off; temporary account names (`~2026-14190-71`); `{{u|…}}`-style user
templates; IPv4 and IPv6 addresses; the name after "by" when "by" follows
edit(s), revision(s) or version(s) (with or without an ID), change(s), or a
time of day; the editor a default revert summary restored, in each edition's
wording ("till senaste version av X", "к версии X", "X による版"); the editor in
navigation popups' summaries; a bot's name opening its own summary; and the
mover's name before "moved page". A link to a tool's page in its author's user
space (`[[Benutzer:Aka/Tippfehler|Tippfehler entfernt]]`) keeps its label and
loses the author. The revert pattern, revision IDs and stated reason are kept.
A name typed into free prose without one of those markers is not caught.

## Talk page activity

| Event type | Trigger |
|---|---|
| [`talk_page_correlated`](events/talk_page_correlated.md) | Article revision has a nearby talk page revision (default: 7 days before, 3 days after) |
| [`talk_thread_opened`](events/talk_thread_opened.md) | New discussion thread created on talk page |
| [`talk_thread_archived`](events/talk_thread_archived.md) | Thread closed/archived |
| [`talk_reply_added`](events/talk_reply_added.md) | Reply posted in an existing thread |
| [`talk_activity_spike`](events/talk_activity_spike.md) | Talk page edits exceed 3x the moving average on a given day |

`refract analyze` and `refract export` read the ten talk-page edits that precede the last analyzed revision and emit all five events from them. Thread events cover the talk edits made since the first analyzed revision; their revision IDs are talk-page revisions. The CLI looks for spikes among the ten talk-page edits that precede the last analyzed revision, within the seven days before it, so most runs emit none. `--spike-factor` sets the multiplier. A spike event names a day, not a revision pair: both revision IDs are 0.

## Access control

| Event type | Trigger |
|---|---|
| [`protection_changed`](events/protection_changed.md) | Page protection level changed (protect, unprotect, modify) |

An event from the protection log carries `protection_log_event`
(`action=<action> logId=<id>`) and, when the entry has them:
`protection_level` (`level=semi|extended|full|template`), the edit protection
the entry set; `protection_reason`
(`category=content_dispute|vandalism|disruption|sockpuppetry|sourcing|other`);
and `protection_summary`, the comment with
[editor names removed](#edit-summaries-carry-no-editor-names).

The level comes from the entry's details or, in entries logged before about
2015, from the `[edit=…]` list in its description or comment. The category
comes from the policy page the comment links (`WP:PP#Content disputes`,
`WP:Vandalism`, `WP:Disruptive editing`, `WP:Sock puppetry`, `WP:INTREF` or
`WP:Verifiability`), or else from its wording ("edit war", "vandalism"), or is
`other`.

Both are categories of what the administrator wrote, not findings about the
page: `content_dispute` means the comment names an edit war or content dispute,
and an unprotection's comment is read the same way. English Wikipedia's policy
names and English wording are recognized; on another wiki, a comment that links
the same policy pages gets the same category, and one that does not is `other`.

## Hidden revisions

| Event type | Trigger |
|---|---|
| [`revision_hidden`](events/revision_hidden.md) | An administrator hid a revision's text, edit summary or editor name from public view |

Administrators hide revisions that break copyright, attack someone or give away private details.
The event records that it happened, and never what was hidden: `before` and `after` are empty, and
the administrator is not named. `toRevisionId` is the hidden revision and `timestamp` is when it
was hidden.

Its facts:

- `revision_hidden`: `fields=text,summary,editor current=text`: the parts hidden then, and the parts hidden now (`none` if it has been undone)
- `hiding_date`: when it was hidden, or `unknown`
- `hiding_reason`: the reason in the wiki's log with [editor names removed](#edit-summaries-carry-no-editor-names), `none given`, or `unknown`
- `hiding_log_event`: `logId=<id>`, when the wiki's log has an entry
- `revision_timestamp`: when the hidden edit was made

Dates and reasons come from the page's public deletion log. The most serious hidings
("suppression", as for leaked personal details) are not in it, nor are hidings logged under an
earlier title of a moved page. Those events say `unknown` for date and reason, and their
`timestamp` is the edit's own, since the field cannot be empty.

With `--since`, a run also reports an older revision that was hidden after that time, so
you'll see it in a scheduled run too. If the wiki doesn't allow access to its log, the run
still finishes, with date and reason `unknown`.

## Event envelope

All events share a common structure:

```typescript
interface EvidenceEvent {
  eventType: EventType;       // one of the types above
  fromRevisionId: number;     // parent revision
  toRevisionId: number;       // revision where the change occurred
  section: string;            // section name
  before: string;             // text/state before
  after: string;              // text/state after
  deterministicFacts: DeterministicFact[]; // why this event was produced
  actorCohort?: ActorCohortSummary;        // optional run-scoped pseudonyms (Actor_1, Actor_2)
  layer: EvidenceLayer;       // observed, policy_coded, model_interpretation, speculative, unknown
  timestamp: string;          // ISO 8601
}
```
