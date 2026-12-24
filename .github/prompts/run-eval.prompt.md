---
agent: agent
description: Check Refract's events against the benchmark pages
tools: ['run/terminal']
---
Run the evaluation and report what it found. It reads real pages, so it needs access to Wikipedia.

```
bun run build
bun packages/cli/dist/src/cli.js eval                          # every benchmark page
bun packages/cli/dist/src/cli.js eval --page "Page title"      # one of them
bun packages/cli/dist/src/cli.js eval --ground-truth builtin   # labeled examples instead
```

Report the cases that passed, the ones that missed an expected event, and any that could not be read.
Read `packages/eval/AGENTS.md` before you change a case or a label.
