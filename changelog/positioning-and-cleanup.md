### Changed
- **The README and documentation site now state what Refract is, the problem it solves, where it fits in the ecosystem, why the record matters and why the observation layer is hard to replace.** The landing page and Why Refract? page answer those questions directly.

### Removed
- **`AnalyzerRegistry`, `RegisteredAnalyzer` and `registry` exports from `@refract-org/analyzers`.** The registry was unused, duplicated simplified analyzer logic that could drift from the canonical pipeline, and had no tests; use the exported analyzer functions and `buildRevisionEvents` instead.
