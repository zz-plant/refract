---
title: "A git log for Wikipedia"
template: splash
hero:
  tagline: "<p>Refract shows how a page's sentences, citations, and structure changed, revision by revision, with the source revisions behind each observation. It works on Wikipedia and any other MediaWiki wiki, and on a document's history in Git or a folder of its dated copies.</p><p>It runs locally under deterministic rules, with no API key or model. Your review process decides what the changes mean.</p>"
  image:
    html: '<figure class="hero-log"><figcaption>Pluto, first sentence, 24 August 2006 (UTC)</figcaption><ol><li><time>13:39</time><a href="https://en.wikipedia.org/w/index.php?oldid=71593043">Pluto <strong>is</strong> the ninth…</a></li><li><time>13:41</time><a href="https://en.wikipedia.org/w/index.php?diff=71593296&amp;oldid=71593165">Pluto <strong>was until recently considered</strong> the ninth…</a></li><li><time>14:09</time><a href="https://en.wikipedia.org/w/index.php?diff=71597482&amp;oldid=71597389">Pluto <strong>is widely considered</strong> the ninth…</a></li><li><time>14:37</time><a href="https://en.wikipedia.org/w/index.php?diff=71601937&amp;oldid=71601076">Pluto <strong>was considered</strong> the ninth…</a></li></ol><p class="hero-log-note">4 of 43 revisions in one hour. <a href="#start-with-one-change">Full table</a> · Text by Wikipedia contributors, <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA</a></p></figure>'
  actions:
    - text: "Try it in your browser"
      link: "viewer/?src=../pluto-events.ndjson"
      icon: right-arrow
    - text: "Install the CLI"
      link: "quickstart/"
      variant: secondary
---

## Start with one change

On 24 August 2006, the International Astronomical Union reclassified Pluto as a dwarf planet. Wikipedia's Pluto article went through 43 revisions in under an hour that afternoon. Here is what Refract reports for its first sentence:

| UTC | First sentence | Source |
|-----|----------------|--------|
| 13:39 | Pluto **is** the ninth and smallest of the traditional planets of the Solar system, though its status as a planet has been disputed… | [revision](https://en.wikipedia.org/w/index.php?oldid=71593043) |
| 13:40 | Pluto **is** the ninth and smallest of the traditional planets of the Solar system, but on August 24, 2006 it was 'demoted'… | [diff](https://en.wikipedia.org/w/index.php?diff=71593165&oldid=71593043) |
| 13:41 | Pluto **was until recently considered** the ninth… | [diff](https://en.wikipedia.org/w/index.php?diff=71593296&oldid=71593165) |
| 13:59 | Pluto **is considered** the ninth and smallest of the traditional planets of the Solar system, except by the IAU… | [diff](https://en.wikipedia.org/w/index.php?diff=71595967&oldid=71595813) |
| 14:09 | Pluto **is widely considered** the ninth… | [diff](https://en.wikipedia.org/w/index.php?diff=71597482&oldid=71597389) |
| 14:10 | Pluto **was considered** the ninth… | [diff](https://en.wikipedia.org/w/index.php?diff=71597671&oldid=71597482) |
| 14:20 | Pluto **at one time was considered** the ninth… | [diff](https://en.wikipedia.org/w/index.php?diff=71599252&oldid=71599033) |
| 14:37 | Pluto **was considered** the ninth and smallest of the planets of the Solar system… | [diff](https://en.wikipedia.org/w/index.php?diff=71601937&oldid=71601076) |

Rows are excerpts and skip the edits between them. [Open the captured events in the viewer](https://zz-plant.github.io/refract/viewer/?src=../pluto-events.ndjson) · [Walkthrough](https://github.com/refract-org/refract/blob/main/docs/example-output.md). Article text by Wikipedia contributors, [CC BY-SA](https://creativecommons.org/licenses/by-sa/4.0/).

Follow that sentence yourself (Node.js 20+ and network access). This prints it from each of the 43 revisions:

```bash
npx @refract-org/cli@0.12.0 claim "Pluto" --text "ninth and smallest" --from 71593043 --to 71601937
```

## What you receive

<div class="features-grid not-content">
  <div class="feature-card">
    <h3>Changed text</h3>
    <p>Sentence observations include the wording before and after the transition.</p>
  </div>
  <div class="feature-card">
    <h3>Source changes</h3>
    <p>Citation events identify references added, removed, or replaced.</p>
  </div>
  <div class="feature-card">
    <h3>Revision context</h3>
    <p>Events carry revision identifiers, sections, timestamps, and analyzer provenance.</p>
  </div>
  <div class="feature-card">
    <h3>Repeatable observations</h3>
    <p>The same captured inputs, analyzer versions, and configuration produce the same observations.</p>
  </div>
  <div class="feature-card">
    <h3>Files for your tools</h3>
    <p>Export NDJSON for a notebook, SQL query, browser viewer, or downstream review process.</p>
  </div>
  <div class="feature-card">
    <h3>Inspectable history</h3>
    <p>Follow the analyzed revision span back to each source revision, and verify a record's hashes.</p>
  </div>
</div>

## Choose a workflow

<div class="usecase-grid not-content">
  <div class="usecase-card">
    <h3>Review changes to wiki pages you rely on</h3>
    <p>See what changed on each page since your last review. Refract remembers the last revision you acknowledged, and checking for new edits never marks them reviewed: you do that yourself, after reading the report.</p>
    <div class="usecase-steps"><a href="review/">Review guide</a></div>
  </div>
  <div class="usecase-card">
    <h3>Inspect an earlier record</h3>
    <p>Find a revision at or before a date, or compare a bounded span of revisions.</p>
    <div class="usecase-steps"><a href="quickstart/">Quick start</a> · <a href="cli/#refract-snapshot">Snapshot command</a></div>
  </div>
  <div class="usecase-card">
    <h3>Use changes as data</h3>
    <p>Select events such as removed citations and inspect their source context in your own tools.</p>
    <div class="usecase-steps"><a href="integrations/">Data integrations</a> · <a href="mcp/">MCP access</a></div>
  </div>
</div>

## Scope

<div class="split-columns not-content">
  <div class="column-card focus">
    <h4>Available revision histories</h4>
    <p>The CLI fetches Wikipedia and compatible MediaWiki histories. Library consumers can supply versioned text through the shared revision model.</p>
  </div>
  <div class="column-card out-of-scope">
    <h4>Observation limits</h4>
    <p>An arbitrary web URL does not supply a revision history. First observed means first in the analyzed range. Wording changes alone do not establish a dispute or whether a statement is supported. Hash verification checks record consistency; it does not establish complete coverage or authenticate a source. Export metadata can vary between runs that produce the same observations.</p>
  </div>
</div>

## One repository, optional interfaces

| Interface | Use it for |
|-----------|------------|
| [CLI and libraries](sdk.md) | Fetch, compare, review, and export source histories; use the built-in explorer |
| [Browser viewer](visualizer.md) | Browse events with no install: [open it on the Pluto events](https://zz-plant.github.io/refract/viewer/?src=../pluto-events.ndjson), or drop in an exported NDJSON file, which stays in your browser |
| [Python adapter](python-sdk.md) | Call the CLI from notebooks and read events as dataclasses or DataFrames |

All three live in [the Refract repository](https://github.com/refract-org/refract). Event contracts and reproducible examples are maintained with the engine. The public [review](../../../../../docs/review.md) and [history-range](../../../../../docs/usage.md) pages are built directly from those core guides.

## License

The engine is AGPL-3.0. If you modify it and deploy it as a network service, you must release your modifications. For proprietary integration without AGPL obligations, [NextConsensus](https://nextconsensus.com) offers commercial licenses.

This site's original documentation is CC-BY-4.0; included core guides retain their source license. Built and maintained by NextConsensus.
