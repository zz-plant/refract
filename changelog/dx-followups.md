### Added
- **`bun run test:live`** works on Windows as well as macOS and Linux.

### Changed
- **`analyze --pages-file` skips a failed page and keeps going** instead of aborting the batch. It prints each failure and exits with status 2 if any page failed.
- **`--config` errors name the file** (and the line for a bad revert pattern), and the docs note that keys may be camelCase or snake_case.

### Fixed
- **`@refract-org/mcp` reports its real package version** in `serverInfo` instead of a stale `0.1.0`.
