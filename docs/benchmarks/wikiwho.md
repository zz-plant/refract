# Refract measured against WikiWho

[WikiWho](https://www.mediawiki.org/wiki/WikiWho) follows every word of a Wikipedia page and records which revision added it and which ones took it out. Refract compares each revision with the one before and reports changed sentences, citations, templates, links and categories as events. Both answer one question: which edit added, or removed, this word?

For five English Wikipedia pages, this is how often Refract reports the word at the edit WikiWho names.

| Page | Edits | Words added: same edit | Words removed: same edit |
|---|---|---|---|
| Bitcoin (2010) | 34 | 93.3% (629 of 674) | 63.6% (7 of 11) |
| GPT-4 | 7 | 100.0% (46 of 46) | 100.0% (7 of 7) |
| CRISPR | 32 | 92.3% (228 of 247) | 92.5% (1,125 of 1,216) |
| Earth | 78 | 84.1% (514 of 611) | 65.1% (337 of 518) |
| Climate change | 35 | 52.9% (165 of 312) | 49.3% (73 of 148) |
| All | 186 | 83.7% (1,582 of 1,890) | 81.5% (1,549 of 1,900) |

Measured on 29 December 2026 with Refract 0.16.1 (commit `bb01973`).

## Where they differ

- **Citations kept in a bibliography list.** Refract tracks citations inside `<ref>` tags. On Climate change, one edit swapped the 2024 edition of a paper for the 2025 one in the list of sources, with its long author list, and Refract reported only that the section had changed. That one edit accounts for about half of the words missed on the page (118 of 222).
- **Images and captions.** File names, sizes and alt text are often missed. Most of the difference on Earth comes from edits that swapped pictures.
- **Words that moved.** When "Climate change in a broader sense also includes…" became "In a broader sense, climate change also includes…", Refract reported the sentence as changed. The two tools disagree about which words stayed in place.

## Method

1. Read every revision in the range, and build Refract's events for each pair of neighbors.
2. **Added:** take the words on the page at the last revision that WikiWho dates to an edit in the range.
3. **Removed:** take the words on the page at the first revision, and the first edit in the range that WikiWho says took each one out.
4. A word counts as agreed when a Refract event at that same edit lists it as added, or removed. A word that appears three times has to be reported three times.

Words are lower case letters and digits; punctuation and wiki markup are dropped. Events of type `section_reorganized` are left out, because they carry a section's whole text whether or not a word changed.

The table shows how much of what WikiWho records turns up in Refract's events. It doesn't count what Refract reports beyond that, such as a word added and taken out again within the range. The pages are a small sample, picked from the [benchmark pages](../../BENCHMARK.md) for ranges that WikiWho could answer for.

## Inputs

| Page | From revision | To revision |
|---|---|---|
| Bitcoin | 345930425 | 369393212 |
| GPT-4 | 1358825976 | 1368364186 |
| CRISPR | 1356786191 | 1369215477 |
| Earth | 1356657927 | 1370989416 |
| Climate change | 1357748826 | 1371527404 |

## Run it yourself

```bash
bun install && bun run build
bun scripts/benchmark-wikiwho.ts --misses
```

`--misses` also lists the words the two disagree on, edit by edit. If your machine can't reach Wikipedia or WikiWho, run the `Benchmarks` workflow on GitHub: it prints the same table in the run's summary.

## ORES

There is no table for ORES. It scored how likely an edit was to be damaging, and Refract doesn't score edits, so the two share no output to compare. Wikimedia is also [shutting it down](https://ores.wikimedia.org/docs) in favor of Lift Wing. [`examples/03-equivalent-to-ores.ts`](../../examples/03-equivalent-to-ores.ts) shows what Refract offers for similar work.
