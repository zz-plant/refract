---
title: "Boundary"
description: "Refract shows how public knowledge changes. Whether a change is true, fair, or important is for people to work out."
---

**Refract shows how public knowledge changes. Whether a change is true, fair, or important is for people to work out.**

![Refract boundary diagram](boundary.svg)

## What Refract is

- A deterministic observation engine
- An audit trail for revision histories
- A framework for extracting structured evidence from unstructured diffs
- A platform for evaluating model-assisted interpretations against ground truth

## What Refract is not

- A fact-checker or truth-verification system
- A moderation or content policing tool
- A predictive model for future edits
- A judgment engine for healthcare, finance, or legal decisions
- A replacement for domain expertise

## Where it fits

Refract is the observation layer between revision sources and downstream applications. It turns histories into typed events; consumers decide what matters. [Why Refract?](why-refract.md) explains the problem, the boundary and why this layer is hard to replace.

## Open source

**What changed?** — You can inspect everything Refract produces, reproduce it, and trace it back to its source.

**Not included** — Domain-specific decision judgment. You get the change, and what to do about it is up to you.

## Where the line is

Refract covers one question: "What changed?" Anything that rates a change as *good*, *bad*, *true*, or *false* belongs in a separate tool built on top of it.
