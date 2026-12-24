### Added
- **Build a page's events one revision at a time: `createRevisionEventStepper` and `streamRevisionEvents`** (`@refract-org/analyzers`, #168). They give the same events as `buildRevisionEvents` while holding only the previous revision, and a checkpoint lets a later run pick up where one stopped.
- **`blamePage` says where each sentence of a page came from** (`@refract-org/analyzers`, #168): the revision that added it, the edits that changed it, when it was removed and put back, and how long it has lasted.
- **`extractTables` and `diffTables` compare tables, and `extractAllTemplates` and `diffAllTemplateParams` compare templates used more than once on a page** (`@refract-org/analyzers`, #168).
- **`WikimediaStreamClient` can follow several wikis, titles and namespaces, and reconnects by itself** (`@refract-org/ingestion`, #168). It resumes from the last event it saw, and an `AbortSignal` stops it.

### Changed
- **Several analyzers do less repeated work, with the same output** (#168, #173): talk-page parsing and matching, edit clusters, citation networks, protection logs, text comparison and XML dumps.
