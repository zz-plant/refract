### Fixed
- **The release container image no longer fails the vulnerability and secret scan.** The image upgrades its Debian packages during the build, removes the Bun install cache, and reinstalls production dependencies only, so no test-only packages ship in it.
