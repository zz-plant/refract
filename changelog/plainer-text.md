### Changed
- **Help, errors, reports and notifications are easier to read** (#172). JSON and NDJSON output, event names, flags, exit codes and review report IDs are the same, apart from error text inside run receipts. If you match on printed text, check `Analyzing "X" at depth:`, `=== Passage History Summary ===`, `observing since`, and `N resolved` in `cron`, which is now `N no longer seen`.
