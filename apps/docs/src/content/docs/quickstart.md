---
title: "Quick start"
description: "Try Refract in your browser, or follow the CLI walkthrough to compare two revisions and save the results for your own tools."
---

Try Refract in your browser, or follow the CLI walkthrough to compare two revisions and save the results for your own tools.

[Léelo en español](es/quickstart.md).

## Try it without installing

[Type a Wikipedia page's title](https://zz-plant.github.io/refract/try/) to see what its last ten edits changed. Your browser reads the page from Wikipedia and compares the versions itself.

[Open the viewer on the captured Pluto events](https://zz-plant.github.io/refract/viewer/?src=../pluto-events.ndjson) to step through a sentence changing across four revisions. Nothing is uploaded and nothing needs installing. [See a history change](demo.md) walks through a five-revision sample, and [review changes to wiki pages you rely on](../../../../../docs/review.md) shows the review workflow.

## Use the CLI

The rest of this page is the command-line walkthrough. This walkthrough uses CLI version 0.16.2.

### Install

You'll need Node.js 20+ and npm:

```bash
npm install -g @refract-org/cli@0.16.2
refract --version
```

You'll also need an internet connection to fetch pages from Wikipedia. If you'd rather not install anything globally, `npx @refract-org/cli@0.16.2` runs the same commands and downloads the package when it needs to. See [installation](install.md) for other options.

### Compare two revisions

```bash
refract analyze "Bitcoin" --from 369361755 --to 369393212 --depth detailed --json
```

Both revisions are from 21 June 2010. Look for `citation_removed` in the output. Its `before` and `after` fields show the reference that was taken out, and `fromRevisionId` and `toRevisionId` say which edit it was. You can compare that with [the same edit on Wikipedia](https://en.wikipedia.org/w/index.php?title=Bitcoin&diff=369393212&oldid=369361755). You'll see that the reference was removed, though not why.

`--json` prints one event per line, as NDJSON. Without it, the results open in your browser if you're at an interactive terminal and there's something to show.

Give a range with `--from`, `--to`, or `--since` when you can. Without one, `--depth brief` reads the latest 20 revisions, but `detailed` and `forensic` can fetch the page's whole history. Depth also sets how much text comes with each event (see [depth levels](depth.md)).

### Browse the changes

`refract explore "Bitcoin"` opens a timeline in your browser. Add `--from`, `--to`, and `--depth` to see the same range as above. To look at the exact file you export in the next step, use the [browser viewer](visualizer.md).

### Save events

```bash
refract export "Bitcoin" --from 369361755 --to 369393212 --format ndjson > bitcoin-events.ndjson
```

Open this file in your data tools or the [browser viewer](visualizer.md). The viewer reads this one-event-per-line format, so evidence bundles and saved review reports won't open in it.

### Look up an earlier version

```bash
refract snapshot "Bitcoin" --at "2010-06-21"
```

This finds the page as it stood at the end of that date (UTC) and prints its details with a preview of the text. Here that's revision 369431905, from 21:05 that evening. If someone reverted that revision within 48 hours, you get the one before it instead, along with a line saying `Skipped rev N`. Add `--keep-reverted` to see the reverted one anyway. The preview stops at 2,000 characters, so use the revision ID to read the whole page.

### Track a passage

```bash
refract claim "Bitcoin" --text "blockchain" --limit 50
```

This searches the latest 50 revisions, so the first match is the first one among those 50. A passage can also be missed if it was reworded a lot or if a revision's text isn't available. See [history selection and output](../../../../../docs/usage.md) for the details.

## Next steps

- [Review changes to wiki pages you rely on](../../../../../docs/review.md)
- [CLI reference](cli.md) — flags and output formats
- [Data integrations](integrations.md) — use the results in your own tools
