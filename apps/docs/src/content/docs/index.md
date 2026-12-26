---
title: "A git log for Wikipedia"
template: splash
hero:
  tagline: "<p>See how a Wikipedia page's sentences, citations, and structure changed, edit by edit, with the revision behind every change. It also works on other MediaWiki wikis, and on documents you keep in Git or as dated copies.</p><p>It runs on your own computer, with no API key or AI model.</p>"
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

<div class="status-chips not-content">
  <span>deterministic</span>
  <span>no API key</span>
  <span>runs locally</span>
</div>

## Start with one change

On 24 August 2006, the International Astronomical Union reclassified Pluto as a dwarf planet. Wikipedia's Pluto article went through 43 revisions in under an hour that afternoon. Here's how the first sentence changed along the way:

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

These are excerpts, with some of the edits in between left out. [Open the full set in the viewer](https://zz-plant.github.io/refract/viewer/?src=../pluto-events.ndjson) · [Walkthrough](https://github.com/zz-plant/refract/blob/main/docs/example-output.md). Article text by Wikipedia contributors, [CC BY-SA](https://creativecommons.org/licenses/by-sa/4.0/).

To see that sentence in all 43 revisions, run this (you'll need Node.js 20+ and an internet connection):

```bash
npx @refract-org/cli@0.14.1 claim "Pluto" --text "ninth and smallest" --from 71593043 --to 71601937
```

## What you get

<div class="features-grid not-content">
  <div class="feature-card">
    <h3>Changed text</h3>
    <p>When a sentence is reworded, you see the old wording and the new.</p>
  </div>
  <div class="feature-card">
    <h3>Source changes</h3>
    <p>See which references were added, removed, or swapped for another.</p>
  </div>
  <div class="feature-card">
    <h3>Where and when</h3>
    <p>Every change comes with its date, its revision IDs, and usually the section it was in.</p>
  </div>
  <div class="feature-card">
    <h3>Repeatable results</h3>
    <p>Run the same version on the same revisions with the same settings, and you get the same changes.</p>
  </div>
  <div class="feature-card">
    <h3>Files for your tools</h3>
    <p>Export to NDJSON and open it in a notebook, a SQL query, or the browser viewer.</p>
  </div>
  <div class="feature-card">
    <h3>A trail you can check</h3>
    <p>Trace any change back to the revision it came from, and check that an export's hashes still match.</p>
  </div>
</div>

## Three ways to use it

<div class="usecase-grid not-content">
  <div class="usecase-card">
    <h3>Review changes to wiki pages you rely on</h3>
    <p>See what changed on each page since your last review. New edits stay on the list until you've read the report and marked it reviewed.</p>
    <div class="usecase-steps"><a href="review/">Review guide</a></div>
  </div>
  <div class="usecase-card">
    <h3>Look up an earlier version</h3>
    <p>Find out what a page said on a given date, or see every change between two revisions.</p>
    <div class="usecase-steps"><a href="quickstart/">Quick start</a> · <a href="cli/#refract-snapshot">Snapshot command</a></div>
  </div>
  <div class="usecase-card">
    <h3>Use changes as data</h3>
    <p>Pull out just the changes you care about, such as removed citations, and work with them in your own tools.</p>
    <div class="usecase-steps"><a href="integrations/">Data integrations</a> · <a href="mcp/">MCP access</a></div>
  </div>
</div>

## Good to know

<div class="split-columns not-content">
  <div class="column-card focus">
    <h4>What you can run it on</h4>
    <p>Wikipedia, any other MediaWiki wiki, a file's history in Git, or a folder of dated copies. If you use the library, you can pass in any text you have versions of.</p>
  </div>
  <div class="column-card out-of-scope">
    <h4>How to read the results</h4>
    <p>“First seen” means first in the revisions you analyzed, so a shorter range can miss an earlier appearance. New wording doesn't prove there was a dispute, and a citation doesn't prove that the source backs up the sentence. Matching hashes show that an export is consistent with itself. They don't show that it's complete, or who made it. Details such as the export time can differ between two runs that find the same changes.</p>
  </div>
</div>

## For agents

<div class="agent-callout not-content">
  <p>Agents can read this site as text, call Refract over MCP, and copy any code block as a prompt.</p>
  <div class="agent-links">
    <a href="agents/">Agents guide</a>
    <a href="llms.txt">llms.txt</a>
    <a href="llms-full.txt">llms-full.txt</a>
    <a href="mcp/">MCP server</a>
  </div>
</div>

## Ways to run it

| Tool | Use it to |
|-----------|------------|
| [CLI and libraries](sdk.md) | Fetch, compare, review, and export page histories, or browse them in the built-in explorer |
| [Browser viewer](visualizer.md) | Browse changes with nothing to install: [open it on the Pluto events](https://zz-plant.github.io/refract/viewer/?src=../pluto-events.ndjson), or drop in an exported NDJSON file, which stays in your browser |
| [Python adapter](python-sdk.md) | Work from a notebook, with changes as dataclasses or DataFrames |

All three live in [the Refract repository](https://github.com/zz-plant/refract). Two guides worth reading next: [reviewing pages you rely on](../../../../../docs/review.md) and [choosing a history range](../../../../../docs/usage.md).

## License

The engine is AGPL-3.0. If you modify it and deploy it as a network service, you must release your modifications. For proprietary integration without AGPL obligations, [NextConsensus](https://nextconsensus.com) offers commercial licenses.

This site's original documentation is CC-BY-4.0; included core guides retain their source license. Built and maintained by NextConsensus.
