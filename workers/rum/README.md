# Refract RUM collector

An optional Cloudflare Worker for privacy-friendly Web Vitals and page-error
beacons from the docs site. It accepts small JSON POSTs from
`https://zz-plant.github.io` or a `*.refract-docs.pages.dev` preview, writes one
line per event to Workers Logs, and stores nothing. It sets no cookies and
collects no IDs or page text.

Deploy with `bunx wrangler@4 deploy --config workers/rum/wrangler.toml` after
setting `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Then set the site
variable `REFRACT_RUM_ENDPOINT` to the Worker URL; the docs build reads it as
`PUBLIC_RUM_ENDPOINT` and the client sends nothing when it is unset.
