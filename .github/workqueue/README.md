# Work queue

Pieces of work that are scoped well enough to start. Each has a file, with its status at the top:

| Status | Meaning |
|---|---|
| `proposed` | Written down, but nobody has decided to do it. Ask before starting. |
| `ready` | Decided. Anyone can pick it up. |
| `done` | Merged. Remove the file; git history keeps the record. |

To list what can be picked up:

```bash
grep -l "^status: ready" .github/workqueue/*.md
```

The maintainer moves an item from `proposed` to `ready`. The pull request that finishes an item sets it to `done`, and a follow-up removes the file once it is merged.

A new file needs What, Why, Where to look, Steps, Limits and Done when. Copy one of the open items for the form. The older files name commands and paths as they were at the time, so check them against [AGENTS.md](../../AGENTS.md).
