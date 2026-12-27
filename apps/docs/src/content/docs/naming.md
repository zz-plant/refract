---
title: "Naming conventions"
description: "The command is refract, the same as the project. refract analyze \"Bitcoin\" analyzes the revision history of the Bitcoin article. The original command name…"
---

This page records naming decisions for maintainers. To use Refract, start with [Quick start](quickstart.md).

## The split explained

| Name | What it is | Why |
|---|---|---|
| **Refract** | The project | Sequence of observed changes |
| **refract-org** | GitHub organization | npm scope matching; chosen for consistency with the project name |
| **`@refract-org/*`** | npm package scope | All lowercase by npm convention |
| **`refract`** / **`wikihistory`** | CLI commands | `refract` is the primary name; `wikihistory` works as an alias |

## Why `refract` and also `wikihistory`?

The command is `refract`, the same as the project. `refract analyze "Bitcoin"` analyzes the revision history of the Bitcoin article. The original command name, `wikihistory`, still works.

## In code

- Use `Refract` (capital R) as the project name in prose
- Use `@refract-org/<name>` when referencing packages
- Use `refract` as the primary CLI command name; `wikihistory` is an alias
