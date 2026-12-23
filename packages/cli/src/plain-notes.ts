/**
 * The notes on a result, worded for someone reading the terminal. The notes themselves are data: they are in
 * `--json` output, and a review's are hashed into its report ID, so those keep their wording and only the
 * printed text changes. A note with no entry here prints as it is.
 */
const PRINTED: readonly (readonly [RegExp, string])[] = [
  // describeCoverage and review
  [
    /^Selection is limited to (\d+) revisions; it is not the entire history\.$/,
    "This run read at most $1 revisions, so it may not be the whole history.",
  ],
  [
    /^Transitions from before the requested timestamp are outside this selection\.$/,
    "Changes from before the start time aren't included.",
  ],
  [
    /^Requested endpoints or intervening parent revisions are missing\.$/,
    "Some revisions in this range couldn't be found, so changes next to them aren't shown.",
  ],
  [
    /^Some source text is unavailable; those transitions were not analyzed\.$/,
    "The text of some revisions isn't available, so changes next to them aren't shown.",
  ],
  [
    /^Parent links are unavailable for some inputs; continuity is unverified\.$/,
    "The source doesn't say which revision each one followed, so some could be missing in between.",
  ],
  [
    /^The fetch limit was reached before the requested end\. Increase --limit and resume\.$/,
    "This run reached its limit before the end of the range. Raise --limit or run it again to read the rest.",
  ],
  [/^At least two revisions are needed to compare text\.$/, "It takes at least two revisions to compare anything."],
  [
    /^Initial baseline only\. Earlier history has not been reviewed\.$/,
    "This is your starting point, so there's nothing to compare yet. Earlier edits aren't covered.",
  ],
  [
    /^The source is still at the selected baseline; there are no newer revisions\.$/,
    "There are no new edits since your starting point.",
  ],
  // claimHistory
  [
    /^Matching covers (\d+) fetched revisions, not the page's entire history\.$/,
    "This covers $1 revisions, which may not be the page's whole history.",
  ],
  [
    /^Partial matches use sentence word overlap; they do not establish that two passages express the same statement\.$/,
    "A partial match shares many of the same words, but it may not say the same thing.",
  ],
  [
    /^The legacy contested label records repeated wording changes or disappearance and return, not an observed discussion dispute\.$/,
    '"Contested" means the text changed more than once, or was taken out and put back. It doesn\'t mean editors argued about it.',
  ],
  [
    /^Each transition lies between two fetched revisions; where they are not adjacent, the change could be in any revision between them\.$/,
    'Where a change says "not adjacent", it could have been made in any edit between the two revisions.',
  ],
  // fieldHistory
  [
    /^Values are read from (\d+) fetched revisions, not the page's entire history\.$/,
    "This covers $1 revisions, which may not be the page's whole history.",
  ],
  [
    /^A value is the parameter's wikitext as the page stored it; Refract does not evaluate whether it is correct\.$/,
    "Values are shown as the page had them. Refract doesn't check whether they're right.",
  ],
  [/^(\d+) revision\(s\) had their text withheld and were skipped\.$/, "Skipped because their text is hidden: $1."],
  // linksearch
  [
    /^Pages are those that link to the domain now\. A link removed from a page before this search is not found; analyze a page's history to see links that came and went\.$/,
    "These pages link to the domain now. To find links that were added and later removed, analyze a page's history.",
  ],
];

export function plainNote(note: string): string {
  for (const [pattern, printed] of PRINTED) if (pattern.test(note)) return note.replace(pattern, printed);
  return note;
}
