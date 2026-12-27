---
title: "A git log for public knowledge"
template: splash
hero:
  tagline: "<p>See how a page's sentences, citations, and structure changed, revision by revision, with the source behind every change. Point it at a MediaWiki wiki, an XML dump, Wayback snapshots, a Git history, or a folder of dated copies — or pass in any versioned text.</p><p>Refract is the open observation layer between revision histories and the people and systems that depend on them. It runs on your own computer, with no API key or AI model.</p>"
  image:
    html: '<figure class="hero-log" data-hero-log><div class="hero-log-head"><span class="hero-log-live" aria-hidden="true"></span><figcaption>Pluto · first sentence · 24 Aug 2006 UTC</figcaption><span class="hero-log-count">43 revisions / 1 h</span></div><div class="hero-log-stage" aria-live="polite"><p class="hero-log-sentence" data-hero-sentence>Pluto <del>was until recently considered</del> <ins>is widely considered</ins> the ninth…</p><div class="hero-log-meta"><time data-hero-time>14:09 UTC</time><a data-hero-link href="https://en.wikipedia.org/w/index.php?diff=71597482&amp;oldid=71597389">view diff ↗</a></div></div><div class="hero-log-track" role="group" aria-label="Pluto first sentence revisions"><button type="button" class="hero-log-point" aria-pressed="false" data-hero-point data-time="13:39 UTC" data-sentence="Pluto <strong>is</strong> the ninth and smallest of the traditional planets of the Solar system, though its status as a planet has been disputed…" data-link="https://en.wikipedia.org/w/index.php?oldid=71593043"><span class="hero-log-time">13:39</span><span class="hero-log-label">is</span></button><button type="button" class="hero-log-point" aria-pressed="false" data-hero-point data-time="13:41 UTC" data-sentence="Pluto <del>is</del> <ins>was until recently considered</ins> the ninth and smallest of the traditional planets of the Solar system…" data-link="https://en.wikipedia.org/w/index.php?diff=71593296&amp;oldid=71593165"><span class="hero-log-time">13:41</span><span class="hero-log-label">was</span></button><button type="button" class="hero-log-point" aria-pressed="true" data-hero-point data-time="14:09 UTC" data-sentence="Pluto <del>was until recently considered</del> <ins>is widely considered</ins> the ninth…" data-link="https://en.wikipedia.org/w/index.php?diff=71597482&amp;oldid=71597389"><span class="hero-log-time">14:09</span><span class="hero-log-label">is widely</span></button><button type="button" class="hero-log-point" aria-pressed="false" data-hero-point data-time="14:37 UTC" data-sentence="Pluto <del>is widely considered</del> <ins>was considered</ins> the ninth and smallest of the planets of the Solar system…" data-link="https://en.wikipedia.org/w/index.php?diff=71601937&amp;oldid=71601076"><span class="hero-log-time">14:37</span><span class="hero-log-label">was</span></button></div><p class="hero-log-note">4 of 43 revisions in one hour. <a href="#start-with-one-change">Full table</a> · Text by Wikipedia contributors, <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA</a></p></figure>'

  actions:
    - text: "Try it in your browser"
      link: "viewer/?src=../pluto-events.ndjson"
      icon: right-arrow
    - text: "Install the CLI"
      link: "quickstart/#use-the-cli"
      variant: secondary
---

<div class="status-chips not-content">
  <span>deterministic</span>
  <span>no API key</span>
  <span>runs locally</span>
  <span>any versioned text</span>
  <span>27 event types</span>
  <span>8 MCP tools</span>
  <span>6 export formats</span>
  <span>verifiable bundles</span>
</div>

## What it is, and why it exists

<div class="positioning-grid not-content">
  <div class="positioning-card">
    <h3>What it is</h3>
    <p>An open, deterministic observation engine for versioned public knowledge. It turns revision histories into typed events with the revision pair, section, timestamp and facts behind every change — the same inputs and version give the same output, byte for byte.</p>
  </div>
  <div class="positioning-card">
    <h3>The problem</h3>
    <p>Public knowledge changes constantly, but the record is trapped in raw diffs. Page history shows one edit at a time; editor analytics show statistics; current-page APIs hide the past. A reusable, machine-readable account of what changed is missing, so every team rebuilds scrapers and diff parsers and answers about change are hard to audit.</p>
  </div>
  <div class="positioning-card">
    <h3>Where it fits</h3>
    <p>Between sources and consumers. Refract reads MediaWiki APIs, XML dumps, Wayback, Git and dated copies, and feeds researchers, reviewers, RAG and agent pipelines, model evaluations, and domain applications such as NextConsensus and ism.wiki. It observes change; truth, importance and action belong downstream.</p>
  </div>
  <div class="positioning-card">
    <h3>Why it matters</h3>
    <p>Without a shared, reproducible record, the public trail behind a claim is hard to check, RAG systems cannot tell stable text from contested text, evaluations cannot measure what was public at a cutoff, and silent removals go unnoticed. Refract gives that layer to everyone, in the open.</p>
  </div>
  <div class="positioning-card">
    <h3>Why it is hard to replace</h3>
    <p>The value is accumulated correctness: real wikitext and MediaWiki edge cases across languages, 27 versioned event types with stable identities, byte-reproducible output, verifiable bundles, privacy-preserving defaults, and a boundary downstream products can trust. A closed replacement would also ask people to trust a record they cannot inspect.</p>
  </div>
</div>

[Read the full case for Refract →](why-refract.md)

## Start with one change

On 24 August 2006, the International Astronomical Union reclassified Pluto as a dwarf planet. The Pluto article on Wikipedia went through 43 revisions in under an hour that afternoon. Here's how the first sentence changed along the way:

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
npx @refract-org/cli@0.15.0 claim "Pluto" --text "ninth and smallest" --from 71593043 --to 71601937
```

## What you get

<div class="features-grid not-content">
  <div class="feature-card">
    <h3>27 kinds of change</h3>
    <p>Sentences, citations, templates, sections, page moves, categories, wikilinks, reverts, edit clusters, talk-page activity, protection changes and hidden revisions. <a href="events.md">See the full taxonomy</a>.</p>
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
    <h3>Any history you have</h3>
    <p>A MediaWiki wiki, an XML dump, Wayback snapshots, a Git history, or a folder of dated copies. Library callers can pass any versioned text. <a href="cli.md#other-revision-sources">Other revision sources</a>.</p>
  </div>
  <div class="feature-card">
    <h3>Evidence you can verify</h3>
    <p>Export a bundle with a SHA-256 hash, a replay manifest with a Merkle root, inclusion proofs, or an Ed25519-signed manifest. <a href="bundle-manifest.md">Bundle formats</a>.</p>
  </div>
  <div class="feature-card">
    <h3>Six export formats</h3>
    <p>JSON, NDJSON, CSV, HTML, Parquet or SQLite, ready for a notebook, a SQL query, or the browser viewer. <a href="cli.md#refract-export">Export options</a>.</p>
  </div>
  <div class="feature-card">
    <h3>Built for agents</h3>
    <p><code>refract mcp</code> starts a stdio or Streamable HTTP MCP server with eight tools for agents. No API key. <a href="mcp.md">MCP setup</a>.</p>
  </div>
  <div class="feature-card">
    <h3>No editor names</h3>
    <p>Edit summaries are scrubbed of editor names and IPs before events are written. <a href="events.md#edit-summaries-carry-no-editor-names">How summaries are cleaned</a>.</p>
  </div>
</div>

## Ways to use it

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
  <div class="usecase-card">
    <h3>Give it to an agent</h3>
    <p>Start the MCP server and let an agent look up claim history, citations, or an earlier version, with no API key.</p>
    <div class="usecase-steps"><a href="mcp/">MCP setup</a> · <a href="tutorials/mcp-agent/">MCP tutorial</a></div>
  </div>
</div>

## Good to know

<div class="split-columns not-content">
  <div class="column-card focus">
    <h4>What it needs</h4>
    <p>For the CLI, Node.js 20+; the browser viewer needs nothing to install. No account, API key or model. Saved dumps, Git histories and dated copies work offline; live wiki and archive reads need a connection.</p>
  </div>
  <div class="column-card out-of-scope">
    <h4>How to read the results</h4>
    <p>“First seen” means first in the revisions you analyzed, so a shorter range can miss an earlier appearance. New wording doesn't prove there was a dispute, and a citation doesn't prove that the source backs up the sentence. Matching hashes show that an export is consistent with itself. They don't show that it's complete, or who made it. Details such as the export time can differ between two runs that find the same changes.</p>
  </div>
</div>

## For agents

<div class="agent-callout not-content">
  <p class="agent-command"><span class="agent-prompt" aria-hidden="true">$</span> refract mcp</p>
  <p><code>refract mcp</code> starts a stdio MCP server (or <code>refract mcp --http 3000</code> a Streamable HTTP server) with eight tools: <code>analyze</code>, <code>claim</code>, <code>export</code>, <code>snapshot</code>, <code>review</code>, <code>cron</code>, <code>classify</code> and <code>get_statement_history</code>, plus JSON Schema resources and two prompts. It works with Claude Code, Cursor, VS Code, Copilot, Claude Desktop and any MCP client, with no API key. Agents can also read this site as text and copy any code block as a prompt.</p>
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

All three live in [the Refract repository](https://github.com/zz-plant/refract). See [how Refract compares to alternatives](compare.md). Two guides worth reading next: [reviewing pages you rely on](../../../../../docs/review.md) and [choosing a history range](../../../../../docs/usage.md).

## License

The engine is AGPL-3.0. If you modify it and deploy it as a network service, you must release your modifications. For proprietary integration without AGPL obligations, [NextConsensus](https://nextconsensus.com) offers commercial licenses.

This site's original documentation is CC-BY-4.0; included core guides retain their source license. Built and maintained by NextConsensus.
