### Added
- **Live docs previews, a canary path and instant rollback.** `docs-preview.yml` deploys PR/canary builds to Cloudflare Pages when Cloudflare credentials are configured and comments the URL; `docs-rollback.yml` redeploys a chosen commit to GitHub Pages with the normal smoke checks.
- **Optional privacy-friendly RUM and error reporting.** The docs client sends LCP, CLS and page errors only when `REFRACT_RUM_ENDPOINT` is set; `workers/rum` is a small collector that writes JSON lines to Workers Logs and stores nothing.
### Changed
- **CLI run receipts carry a `traceId`**, and wiki requests in that run send it as `X-Refract-Trace-Id` for end-to-end correlation.
