---
agent: agent
description: Run every check GitHub runs on a pull request, and fix any failures at root cause
---
Run every check:

```
bun run ci
```

If it stops on formatting, the API reference or a captured example, `bun run fix` rewrites those files; read the diff before keeping it. For anything else, fix the root cause. `bun run check` is quicker while you work, because it runs only the tests your change can break. Finish with a passing `bun run ci`. Do not chain multiple fix-attempt commits. One fix, verify, then stop.
