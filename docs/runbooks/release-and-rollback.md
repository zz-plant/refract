# Release, rollback and game-day checklist

Refract publishes packages, a multi-arch container and a static docs site. Keep
this checklist next to a release or an incident.

## Docs site rollback

1. The site is a GitHub Pages artifact built from `main` by
   `.github/workflows/docs-deploy.yml`. To roll back, revert the bad commit on
   `main` (or restore the last good tree) and let the workflow rebuild.
2. For a quick check before reverting, run the same smoke checks locally:
   `bun run test` in `apps/docs`, then `bun run test:e2e` and
   `bun run test:lighthouse`.
3. The deploy job verifies the live URLs after publishing; `uptime.yml` repeats
   the check daily. A failed smoke check does not undo the deploy — revert and
   redeploy.
4. Hashed JS/CSS assets are immutable; HTML, `llms.txt`, `palette-index.json`
   and `feed.xml` are the files to check when a stale cache is suspected.

## npm package rollback

1. Published versions are immutable. Do not `npm unpublish` a version that
   dependents may resolve; deprecate it instead:
   `npm deprecate @refract-org/<pkg>@<version> "reason; use <version> or later"`.
2. Publish a patch from `main` through `.github/workflows/publish.yml`. The
   workflow uses OIDC trusted publishing and `--provenance`, waits for registry
   readback in dependency order, and skips versions already published.
3. Verify the release locally with `bun scripts/check-release.ts --registry --pack`.
4. GitHub attestations are attached to the release tarballs, standalone CLI
   binaries and container digests; each release also attaches `SHA256SUMS` for
   the macOS/Linux/Windows binaries. Keep the tag and digest in the incident note.
   The Homebrew tap at `zz-plant/homebrew-tap` refreshes `Formula/refract.rb` from
   the latest release daily and can be run on demand from its `Update formula`
   workflow.
5. Every standalone binary is built and smoke-tested on its native runner before
   upload. Optional code signing uses repository secrets:
   - macOS: `MACOS_CERTIFICATE` (base64 `.p12`), `MACOS_CERTIFICATE_PASSWORD`,
     `MACOS_SIGNING_IDENTITY`, `MACOS_NOTARY_APPLE_ID`, `MACOS_NOTARY_TEAM_ID`,
     `MACOS_NOTARY_PASSWORD`. The workflow imports the certificate into a
     temporary keychain, signs with hardened runtime, and submits to `notarytool`.
   - Windows: `WINDOWS_CERTIFICATE` (base64 `.pfx`) and
     `WINDOWS_CERTIFICATE_PASSWORD`. The workflow signs with `signtool` and a
     DigiCert timestamp.
   Without these secrets, binaries are still attested with `SHA256SUMS` and
   build provenance, but Gatekeeper/SmartScreen may warn on first launch. Rotate
   the certificates before they expire and re-run the release workflow.
6. The Python package publishes from `.github/workflows/python-publish.yml` on
   the same tag using PyPI trusted publishing (`skip-existing: true`). Before the
   first publish, add a pending trusted publisher on PyPI for project
   `refract-py`: owner `zz-plant`, repository `refract`, workflow filename
   `python-publish.yml`, environment `pypi`. Then set the repository variable
   `PYPI_PUBLISH=true` (`gh variable set PYPI_PUBLISH --body true`); until it is
   `true`, the Python job is skipped. Run the first upload from `main` with
   `gh workflow run python-publish.yml --ref main`, or let the next release tag
   run it. If a tag only changes JS packages, the upload skips existing files.

7. A package that has never been published cannot use npm OIDC trusted
   publishing for its first upload; npm answers the PUT with 404 until the
   package exists. Publish it once with a maintainer token (`npm login`, then
   `npm publish --access public` in the package directory) and register the
   trusted publisher in the package's npm settings; later releases can use the
   workflow again. This applies to `@refract-org/persistence` until its first
   publish. If the publish job fails after the CLI reached npm, run the `MCP
   registry` workflow manually so `server.json` catches up.

## Publish to winget

`winget install Refract.Refract` works once Microsoft has merged a manifest for the
version. This needs a Windows machine and a GitHub account that has signed
Microsoft's contributor agreement, which their bot asks for on the first pull request.

1. Write the manifest for the version in `packages/cli/package.json`, from any
   machine: `bun scripts/winget-manifest.ts`. It prints the folder it wrote, under
   `winget/`, which Git ignores.
2. On Windows, check that folder and install from it:

   ```powershell
   winget validate --manifest <folder>
   winget settings --enable LocalManifestFiles   # once, as administrator
   winget install --manifest <folder>
   refract --version
   winget uninstall Refract.Refract
   ```

3. Send it: `wingetcreate submit <folder>` opens the pull request to
   `microsoft/winget-pkgs` (`winget install wingetcreate` first).
4. When it has merged, add `winget install Refract.Refract` to
   `apps/docs/src/content/docs/install.md` and `compatibility.md`, which say winget
   isn't published yet.

Do steps 1 to 3 again for each release, or `winget upgrade` stays on the old version.

## Container rollback

1. Pull the previous immutable version tag (or digest) instead of retagging
   `latest` by hand.
2. If a rollback tag is required, point it at the previous digest with
   `docker buildx imagetools create --tag ghcr.io/zz-plant/refract/cli:rollback <previous-digest>`.
3. Verify the digest signature with `cosign verify` before shifting traffic.

## Stale-cache and game-day drill

Run this before a release or after an edge change:

```bash
bun run ci
bun run --cwd apps/docs test:e2e
bun run --cwd apps/docs test:lighthouse
curl -fsS https://zz-plant.github.io/refract/ >/dev/null
curl -fsS https://zz-plant.github.io/refract/llms.txt >/dev/null
curl -fsS https://zz-plant.github.io/refract/viewer/ >/dev/null
```

- Confirm the live site serves the expected commit's `palette-index.json`,
  `feed.xml`, `security.txt` and `mcp/server-card.json`.
- Confirm the previous Docker digest still starts:
  `docker run --rm ghcr.io/zz-plant/refract/cli:<previous-tag> --version`.
- Record the commit, workflow run URL and digest in the release note.

## Schema and state migrations

SQLite cache changes are additive and checked before `ALTER TABLE`; keep a copy
of the cache database before an upgrade if rollback matters. Schema versions are
documented in `SCHEMA_VERSIONING.md` and the compatibility matrix in
`COMPATIBILITY.md`. New event types bump `EVENT_SCHEMA_VERSION`; readers should
ignore unknown event types until they upgrade.

## Live previews, canary and rollback workflows

- **Pull request previews:** `.github/workflows/docs-preview.yml` builds the site
  with the preview base (`SITE_BASE=/`, `VIEWER_BASE=/viewer/`) and, when
  `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set, deploys a Cloudflare
  Pages preview and comments its URL on the PR. Set `CLOUDFLARE_PAGES_PROJECT`
  (default `refract-docs`) to use another project. Without credentials it still
  builds and notes the PR artifact uploaded by Docs site.
- **Canary:** run Docs preview by `workflow_dispatch` with a `ref` input; it
  deploys that ref to the `canary` Pages branch for a live check before merging.
- **Instant rollback:** run **Roll back docs site** (`docs-rollback.yml`) with
  the good commit SHA and a reason. It builds that commit, deploys it to GitHub
  Pages and runs the same smoke checks as a normal deploy.
- **RUM and errors:** the docs client sends Web Vitals (LCP, CLS) and page errors
  only when the `REFRACT_RUM_ENDPOINT` repository variable is set; the optional
  `workers/rum` collector writes one line per event to Workers Logs and stores
  nothing. Deploy it with the RUM worker workflow and set the variable to its
  URL. No cookies, IDs or page text are collected.
- **Trace context:** every CLI run receipt has a `traceId`, and wiki requests in
  that run carry `X-Refract-Trace-Id: <traceId>`. Use it to correlate a receipt
  with wiki request logs or proxy traces.
