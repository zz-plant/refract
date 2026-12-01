# Security considerations

## Credential exposure

CLI flags containing credentials (`--api-key`, `--api-password`) are visible in process listings.

Expanding an environment variable into `--api-key "$WIKI_API_KEY"` still puts
the expanded value in the process arguments. It does not prevent this exposure.
The bearer-token and basic-auth CLI options currently receive values through
arguments. For a gateway that supports the client-header method, Refract reads
`REFRACT_OAUTH_CLIENT_ID` and `REFRACT_OAUTH_CLIENT_SECRET` directly from the
environment. That method requires a compatible gateway; it is not a substitute
for bearer authentication on an arbitrary wiki.

An OAuth 2 consumer is read from `REFRACT_WIKI_CLIENT_ID` and
`REFRACT_WIKI_CLIENT_SECRET`, with no flag. The secret is posted only to the
wiki's token endpoint. The access token it returns is held in memory for the
run and sent only to the wiki that issued it: a Wikimedia consumer's token goes
to Wikimedia's wikis and to no other `--api`.

## Local storage

When using `--cache`, revision content is persisted to `~/.wikihistory/refract.db` (SQLite). This file contains full wikitext from every revision fetched. If you analyze private wikis, this database becomes a local copy of private content.

**Recommendation:** Don't use `--cache` with private wikis on shared machines, or configure `--cache-dir` to an encrypted volume.

## Network

Refract makes outbound HTTPS requests to:
- The configured MediaWiki API (`--api`)
- Slack/email/webhook endpoints when notifications are configured (`--notify-*`)

Every request to a wiki carries a `User-Agent`: the name and contact given in
`--user-agent` or `REFRACT_USER_AGENT`, then Refract's name and version, or
Refract's own name and contact when neither is set.

API transport follows the configured URL. Use an HTTPS endpoint for private
wiki credentials. Bearer and basic-auth credentials use `Authorization`;
gateway client credentials use the `X-OAuth-Client-Id` and
`X-OAuth-Client-Secret` headers. See [instance access](./usage.md#other-mediawiki-instances).

## Reporting vulnerabilities

See [.github/SECURITY.md](../.github/SECURITY.md) for the vulnerability reporting process.
