# ingestion — Agent Instructions

Reads page histories: from a MediaWiki wiki, a dump, the Wayback Machine, a Git repository or a folder of copies. Each source gives the same `Revision` objects.

- **Send requests to a wiki through `MediaWikiClient`.** It shares one rate limit across the process, waits when a wiki asks it to, and names Refract in the User-Agent. A bare `fetch` skips all of that and can get a user blocked.
- **Read errors in the reply's body.** MediaWiki sends most failures with HTTP 200, so a check of the status alone takes a refusal for an empty page.
- **Never return part of a history as if it were all of it.** Throw, or say what is missing.
- **Text a wiki has hidden stays out.** Keep the `hidden` marks on a revision, and don't put hidden text in an error or a log.
- **Don't import `@refract-org/analyzers`,** and import only types from `@refract-org/evidence-graph`. `bun run check:boundaries` checks both.

A change to how a reply is read needs [the live tests](../../AGENTS.md#tests-and-the-network), because the offline ones only know the replies we made up. Tests replace the client's `sleep`, so a test of retries shouldn't take real time.
