The event schema is now 0.6.0, with one new event type, `revision_hidden`. A reader that rejects types it doesn't know needs updating before it takes this release. The `eventId`s of existing events don't change.

### Added
- **Output that quotes a page says where the text came from** (#169). Events and reports carry `attribution`: the page's title, links to the page and its history, and its license where Refract knows it, which is on Wikipedia and its sister projects. CSV and Parquet get four more columns at the end, and HTML gets a footer.
- **Text hidden by an administrator is recorded, and leaves the output** (#169). Each hiding becomes a `revision_hidden` event with the revision, the date and the logged reason. The hidden text, summary and name are removed from Refract's cache, and cached ranges, pending reviews and saved `cron` observations are checked before they are used again. Reports and exports you already saved are not changed.

### Changed
- **The CLI and the MCP server wait when a wiki is behind** (#169). They send `maxlag=5`, the value Wikimedia suggests, and pause until its databases catch up. After five minutes they carry on without it. `--maxlag <seconds>` or `REFRACT_MAXLAG` changes the limit, and `off` turns it off. Library clients send nothing unless you call `setDefaultMaxlag`.
- **Analyzing a page makes at least one more request** (#169), to read the page's deletion log.
