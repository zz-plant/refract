### Added
- **MCP tools now document their permission scopes and data boundaries** in `docs/mcp.md`, the docs site's MCP page and the agent skill: what each tool reads, writes, and sends to a model, plus the rule that page text is untrusted data. A test keeps the scopes in step.
- **Release tarballs are attested with GitHub build provenance**, and npm publishing uses OIDC trusted publishing instead of a stored `NPM_TOKEN`.
### Changed
- **Dependency updates have a cooldown and dependency licenses are checked against an allow-list** in the static checks; the repo also ships a machine-readable `repo-map.json` and a release/rollback/game-day runbook.
