# How Refract Relates to ism.wiki

Refract derives deterministic observations from public revision histories. `ism.wiki` is a public application built downstream of Refract: a dated, citable record of how Wikipedia defines things, free for anyone to question. It dates every lasting wording of an article's first sentence to the edit that made it, so anyone can question a definition without an expert's time or access. Together with [NextConsensus](./refract-and-nextconsensus.md), it demonstrates how both public and commercial applications compose on top of Refract's domain-neutral engine.

## The Split

| | Refract | `ism.wiki` |
|---|---|---|
| **Type** | Open infrastructure (AGPL-3.0) | Public editorial & visualization consumer |
| **Scope** | Domain-neutral observation of versioned sources | Curated concepts ("-isms"), definitional histories, and edit-war context |
| **Writes** | Revision-linked observations, replay manifests, and embeddable viewer panels | Curated topic pages, narratives, external context timelines, and visual essays |
| **Question** | "How did this source change, and when?" | "How did a contested definition or concept evolve over time?" |
| **User** | Developers, researchers, and AI systems | General readers, journalists, and researchers |

Refract's events and longitudinal helpers are purely mechanical. Topic curation, editorial framing, controversy coverage, and judgments about which shift matters live downstream in `ism.wiki`; see [repository boundary](./repository-boundary.md).

## How `ism.wiki` Consumes Refract

- **Three library packages.** `ism.wiki` consumes `@refract-org/evidence-graph`, `@refract-org/ingestion`, and `@refract-org/analyzers` from npm (see [COMPATIBILITY.md](../COMPATIBILITY.md) for current versions).
- **Functions that started in `ism.wiki`.** Dating definitions over several decades turned up edge cases, and the code for them moved into Refract as general-purpose, domain-neutral library functions: `locateChange`, `definitionalSentence`, `definitionHead`, `snapshotAt`, `yearlyPressure`, `timeCoverage`, `findRevertedStates` near-restorations, shortened footnote (`sfn`) tracking, and `redactEditorIdentity`.
- **Embedded panels.** Instead of duplicating diff, citation-anchor, or revert-cluster UI, `ism.wiki` (or any public site) can publish `refract-verification-bundle/v1` JSON or NDJSON exports and embed individual Refract panels chromelessly via `https://zz-plant.github.io/refract/viewer/?src=<bundle-url>&markers=<markers-url>&embed=1&panel=<panel>&theme=light`, or link readers directly to the hosted viewer to check the raw events themselves.
- **One adapter file.** As noted in [COMPATIBILITY.md](../COMPATIBILITY.md) and [AGENTS.md](../AGENTS.md), keeping all `@refract-org/*` imports in a single adapter file means an upgrade touches one file, and `ism.wiki`'s own editorial and presentation code doesn't depend on Refract internals.

## What Stays Downstream

Topic selection, ideological or controversy framing, comparative essays, external-event commentary, and any judgment about editorial intent stay in `ism.wiki`. Refract remains strictly responsible for deterministic ingestion, parsing, diffing, cryptographic verification, and neutral visualization primitives.
