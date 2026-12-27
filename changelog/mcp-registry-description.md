### Fixed
- **The MCP registry entry description fits the registry's 100-character limit.** The shortened description is used in `server.json` and the server card, and `check:release` now rejects an over-long description before a release is tagged.
