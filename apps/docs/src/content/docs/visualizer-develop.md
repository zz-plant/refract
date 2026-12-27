---
title: "Embed and develop the viewer"
description: "Embed Refract panels in articles and reports, or run the viewer locally to develop it."
---

Embed Refract panels in articles and reports, or run the viewer locally to develop it.

To link directly from an external report or research site to a hosted `.ndjson`, `.jsonl`, or `refract-verification-bundle/v1` JSON file (with optional `ExternalTimelineMarker[]` context overlays), pass HTTPS URLs via query parameters:

```text
https://zz-plant.github.io/refract/viewer/?src=https://example.org/events.ndjson&markers=https://example.org/markers.json
```

## Embed in articles and reports

Add `embed=1` and `panel=<id>` to render any single Refract chart or verifiable diff as a chromeless `<iframe>` widget with a provenance footer (`Verified by Refract` + SHA-256 Merkle prefix when loaded from a verification bundle, `Evidence bundle` + bundle hash when loaded from an evidence bundle, + `Open full viewer ↗` link):

```html
<iframe
  src="https://zz-plant.github.io/refract/viewer/?src=https://example.org/bundle.json&markers=https://example.org/markers.json&embed=1&panel=velocity&theme=light"
  width="100%"
  height="320"
  style="border:0;border-radius:10px;"
  loading="lazy"
></iframe>
```

Supported query parameters in embed mode:

- **`panel`**: `velocity`, `diff`, `reverts`, `citations`, `sources`, `certainty`, `timeline`, `wording`, `talk`, or `disputes`
- **`event`**: pins a specific `eventId` (or prefix) when `panel=diff`
- **`theme`**: `light` or `dark` (matches light-background articles or dark dashboards)

In the full viewer toolbar, use **Embed: \<panel\> → Copy iframe** to copy a ready-to-paste `<iframe>` snippet for the active bundle and selected diff. Embedded frames also post `{ type: "refract:resize", height }` via `window.parent.postMessage` so host pages can auto-resize the `<iframe>` height.

## Develop the viewer

To change the viewer, run it from a clone of the repository:

```bash
git clone https://github.com/zz-plant/refract
cd refract
bun install
cd apps/ui
bun run dev
```

The dev server runs at `http://localhost:5173`.

## Source

[Source: `apps/ui`](https://github.com/zz-plant/refract/tree/main/apps/ui) · [Full tutorial](tutorials/refract-ui)
