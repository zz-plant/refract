# @refract-org/persistence

SQLite persistence layer for revisions, claims, events and checkpoints. Uses Node's built-in `node:sqlite`, so it runs on Node.js 22.5+ and on Bun 1.5+ (which implements `node:sqlite`) without a native dependency.

```bash
bun add @refract-org/persistence
```

The CLI installs this package as an optional dependency and loads it only when `--cache` is passed. Node.js 20 can run the rest of the CLI but has no `node:sqlite`; use Node.js 22.5+ or Bun for caching.

## Exports

### Class

- `Persistence` — revisions, claims, events, checkpoints and full-text event queries

### Interface

- `PersistenceAdapter` — the adapter surface: revisions, claims, checkpoints, events and `close`

```ts
import { Persistence } from "@refract-org/persistence";
import type { PersistenceAdapter, PersistenceConfig } from "@refract-org/persistence";

const db = new Persistence({ dbPath: "refract.db" });
db.insertRevisions(revisions);
const cached = db.getRevisions("Earth", { limit: 50, direction: "older" });
db.close();
```

[Refract](https://github.com/zz-plant/refract) · [Docs](https://zz-plant.github.io/refract/)
