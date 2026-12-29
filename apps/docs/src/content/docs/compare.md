---
title: "Wikipedia history tools compared"
description: "This page compares tools for reading a Wikipedia article's history: the built-in page history, XTools, WikiBlame, Who Wrote That? and Refract."
---

This page compares tools for reading a Wikipedia article's history: the built-in page history, XTools, WikiBlame, Who Wrote That? and Refract.

Refract is not a better page-history viewer; it is the observation layer beneath one. It turns a revision history into typed, reproducible events with provenance, and leaves editor attribution, statistics, truth and importance to the tools or applications that use it. For the wider problem and where Refract fits, see [Why Refract?](why-refract.md).

Each one is good for something different:

- the page history lists every edit with its editor, timestamp, edit summary and diff;
- XTools reports statistics about a page's edits and each editor's share of the current text;
- WikiBlame finds the revision in which a given text was inserted or removed;
- Who Wrote That? highlights who wrote each part of the current text;
- Refract lists each change between revisions as an event (sentences, citations, templates, reverts, sections), without saying who made it.

## Wikipedia's page history

Sources: [Help:Page history](https://en.wikipedia.org/wiki/Help:Page_history),
[Manual:Reverts](https://www.mediawiki.org/wiki/Manual:Reverts),
[API:Revisions](https://www.mediawiki.org/wiki/API:Revisions),
[Help:Watchlist](https://en.wikipedia.org/wiki/Help:Watchlist).

| Capability | Page history | Refract |
|---|---|---|
| **View a single revision diff** | Yes — click "prev" on any revision | Yes — each event has the text `before` and `after` |
| **See who edited what** | Yes — username + timestamp per revision | No — events don't identify editors |
| **Find when a sentence first appeared** | Not built in — on English Wikipedia, the history page's "Find addition/removal" link opens WikiBlame | `refract claim "Page" --text "sentence"` → first matching revision + timestamp among the revisions read (the latest 50, or a `--from`/`--to` range) |
| **Track a sentence across its entire lifecycle** | Manual — follow the page history | Automatic — first seen, modified, removed, reintroduced, all timestamped |
| **Detect citation swapping** | Manual — compare each diff's reference section | `citation_replaced` event — `before`/`after` show the old and new source |
| **Detect edit wars** | Partly — undos, rollbacks and manual reverts are tagged, as are the edits they revert; spotting back-and-forth is manual | `revert_detected` events from edit summaries; `edit_cluster_detected` events for three or more edits within an hour |
| **Match article edits to talk page discussion** | Manual — check Talk tab separately | `talk_page_correlated` — finds talk page edits up to 7 days before and 3 days after each article edit |
| **Compare the same topic across language editions** | Manual — open each wiki separately | `refract diff` — side-by-side event counts per wiki; z-score outliers can be listed only when five or six wikis are compared |
| **Query with SQL** | No | DuckDB: `SELECT "eventType", count(*) FROM 'events.jsonl' GROUP BY 1` |
| **Hash an export so others can check it** | Per revision — each revision has a permanent link, and the API returns a SHA-1 of its content | `refract export --manifest` → Merkle root over the event hashes; the same version over the same revision range reproduces it |
| **Automated monitoring** | Watchlist, with optional email when any watched page changes | `refract cron` → Slack, email, webhook alerts; `refract watch` prints new revisions as they arrive |
| **AI agent integration** | No | `refract mcp` → Claude Code, Cursor, VS Code can call Refract tools directly |

## Refract vs. other tools

| Tool | What it does | How Refract differs |
|---|---|---|
| **[XTools](https://www.mediawiki.org/wiki/XTools)** | [Page History](https://www.mediawiki.org/wiki/XTools/Page_History): statistics about a page's edits, such as top editors and edits per year and month. [Authorship](https://www.mediawiki.org/wiki/XTools/Authorship): each editor's share of the current text, by character count. [Blame](https://www.mediawiki.org/wiki/XTools/Blame): the edits that added a given text. Authorship and Blame use WikiWho | Lists each change between revisions as an event, and doesn't say who wrote what |
| **[WikiBlame](https://en.wikipedia.org/wiki/User:Flominator/WikiBlame)** | Uses binary or linear search over a page's revisions to find the one in which a given text was inserted or removed. Works on MediaWiki wikis | `refract claim` follows one passage through each revision it reads (the latest 50 by default, or a `--from`/`--to` range) and prints the matching sentence at each |
| **[Who Wrote That?](https://www.mediawiki.org/wiki/Who_Wrote_That%3F)** | Browser extension for Chrome and Firefox that uses WikiWho to highlight who wrote each part of an article's current text | Shows what changed at each revision, without identifying editors |
| **[WikiWho](https://www.mediawiki.org/wiki/WikiWho)** | Token-level provenance for about 70 Wikipedia editions: who added, removed or reinserted each token, and in which revision | Works with sentences, citations, templates, reverts and sections rather than tokens, and doesn't attribute them to editors. [Measured on five pages](https://github.com/zz-plant/refract/blob/main/docs/benchmarks/wikiwho.md), its events report 84% of the added words and 82% of the removed ones at the same edit as WikiWho |
| **[WhoColor](https://github.com/wikiwho/WhoColor)** | Userscript that colors article text by author, with conflict and age views, built on WikiWho | Gives you data you can query as well as view |
| **[Wikimedia Enterprise](https://meta.wikimedia.org/wiki/Wikimedia_Enterprise/FAQ)** | APIs that deliver Wikimedia project content: daily project snapshots, single articles on demand, and a real-time stream of updates. Free access, and paid plans with service-level agreements | Analyzes a page's past revisions, is open source, and runs on your own computer |
| **[MediaWiki API](https://www.mediawiki.org/wiki/API:Revisions)** | Raw revision data: metadata, content and a SHA-1 of each revision | Works out what changed between revisions, labels each change by type, and keeps track of where it came from |
| **[Internet Archive](https://help.archive.org/help/wayback-machine-general-information/)** | Archived captures of web pages from its crawls | Gives you a list of changes you can query. With `--wayback` it can read these captures |
| **Custom scrapers** | Ad-hoc revision analysis | Comes with 27 event types, repeatable hashes, and a published SDK |

## What's left out on purpose

| Not included | What to expect |
|---|---|
| **Fact-checking** | You'll see that a sentence changed. Whether it's true is for you to check |
| **Sentiment analysis** | Nothing rates an editor's tone or intent |
| **Editor scoring** | Results are about the page, and editors aren't ranked |
| **Prediction** | You only get changes that have already happened |
| **Automated editing** | It only reads pages, and never edits them |

## When to use Refract

- You need to **show** when a claim appeared, with revisions other people can check
- You're looking for **patterns across many revisions** (citations coming and going, bursts of edits, talk page activity)
- You need **exports other people can reproduce and compare** (a Merkle root over the event hashes)
- You want to **watch pages automatically** (cron + notifications)
- You're building a **RAG pipeline** and want to know how stable each claim is
- You want an **AI agent** to look up page histories for you

## Refract vs. AI evaluation tools

You can also use page histories to test AI models: whether a model uses information from after its cutoff, whether the sources it cites ever existed, and whether a retrieval system picks stable passages. Other work covers parts of this: [ExAnte](https://arxiv.org/abs/2505.19533) measures how often a model uses information from after a cutoff, [LLMLagBench](https://arxiv.org/abs/2511.12116) estimates where a model's training data stops, and [WikiTiDe](https://aclanthology.org/2023.ranlp-1.23) is a set of 10,000 pairs of dated Wikipedia definitions. Refract builds its tests from the revision history of the pages you choose, so each answer can be checked against a revision ID.

| Capability | Existing tools | Refract |
|---|---|---|
| **Using information from after the cutoff** | ExAnte scores leakage on its own four tasks | `refract_eval.build_leakage_benchmark()` — the exact revision ID, timestamp, and SHA-256 hash for each claim |
| **Made-up sources** | Check the model's citations one at a time | `refract_eval.check_provenance()` — looks up citation_added/removed/replaced events for a source, to help tell verified, outdated, and hallucinated ones apart |
| **Retrieval quality, weighted by stability** | Embedding similarity only, so contested and stable passages score the same | `refract_eval.score_retrieval_quality()` — scores each passage by revert count, citation churn, and talk activity |
| **How current a model is** | LLMLagBench estimates the training cutoff from questions about dated events | `refract snapshot "Page" --at <date>` — the page as it stood on any date, to compare with the model's answer |
| **Standard benchmark** | Open sets with dated ground truth, such as ExAnte and WikiTiDe, with fixed questions or definitions | [BENCHMARK.md](https://github.com/zz-plant/refract/blob/main/BENCHMARK.md) — 10 standard pages, [their events to download](https://github.com/zz-plant/refract/releases/tag/benchmark-corpus-2026-08-27), submission format, reproducibility requirements |
| **Reproducibility** | Often a script and a table of results | Every exported event has an `eventId` derived by SHA-256. A reviewer who runs the same command over the same revision range gets the same IDs |

## When Wikipedia's UI is enough

- You're checking **one revision diff** quickly
- You need to see **who** made an edit
- You're browsing page history casually

Refract is worth adding when you want to query the changes with SQL, share an export that other people can reproduce, or get a Slack, email or webhook notification when a page changes.
