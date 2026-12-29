# Agent instructions for refract-docs

Refract-docs is the public documentation site for the Refract project — an open-source deterministic observation engine for public revision histories. Its source is `apps/docs` in the Refract monorepo.

## Quick Start

```bash
bun install          # at the repository root; installs every workspace
bun run dev          # http://localhost:4321/refract/ with live reload
bun run build        # Astro + Starlight build to dist/
bun run lint         # Biome check
bun run test         # Builds once, then Vitest checks the built site
```

## Tooling

- **Package manager:** Bun, through the repository root's workspace and lockfile
- **Site:** Astro with Starlight; Markdown through Astro's Sätteri processor, with `links.mjs` as an mdast plugin
- **Search:** Pagefind, built by Starlight into `dist/pagefind/`
- **Linter/Formatter:** Biome
- **Tests:** Vitest
- **Pre-commit:** the repository root's Husky hook runs lint-staged, which uses this directory's `.lintstagedrc.json`
- **CI:** `.github/workflows/docs-site.yml` at the repository root runs lint, tests, build, Playwright/axe and Lighthouse; `docs-deploy.yml` publishes `main` to https://zz-plant.github.io/refract/
- **Commit style:** Conventional Commits

## Verification

```bash
bun run lint     # Biome check
bun run test     # Build, then links, titles, descriptions, JSON-LD, sitemap, llms.txt, feed and budgets
bun run build    # Production build
bun run test:e2e # Playwright chromium/webkit/iPhone tests and axe, after a build
bun run test:lighthouse # Lighthouse CI against the built site
```

`tests/seo.test.ts` requires each page's `description` to quote the page's
own text. `tests/links.test.ts` checks every source link and every link in the
built pages, anchors included, and requires every link in `llms.txt` and
`llms-full.txt` to be an absolute URL the built site answers.

## Repository structure

```
astro.config.mjs              # Starlight config: sidebar, head tags, theme CSS
site.mjs                      # Site URL, name, description, core guides and assets
links.mjs                     # .md links → page URLs; core guide titles from their H1
reference.mjs                 # Per-concept pages: one URL per event type, CLI command and MCP tool
llms.mjs                      # llms.txt sections and the llms-full.txt text
social-card.mjs               # Renders the Open Graph card PNG
viewer.mjs                    # Builds apps/ui into dist/viewer/ after the site build
src/content/docs/             # One Markdown page per URL (title + description frontmatter)
  index.md                    # Home page (splash template, hero actions)
  tutorials/                  # Tutorials
src/content.config.ts         # docs and guides collections, plus the reference collection
src/loaders/reference.ts      # Builds one reference entry per concept from the reference Markdown
src/components/               # Starlight overrides: PageFrame + CommandPalette, Footer, ReferencePage
src/scripts/site.ts           # Command palette, copy-as-prompt, copy buttons, shortcut sheet
src/pages/[guide].astro       # /review/ and /usage/, from docs/review.md and docs/usage.md
src/pages/this-week.astro     # /this-week/, a week's changes on ten Wikipedia pages, from .data/weekly-changes.json
src/pages/try.astro           # /try/, the last ten edits of a page the reader names, read and compared in their browser (try-page.mjs, src/scripts/try-page.ts)
src/pages/events/[type].astro # /events/<type>/ per event type
src/pages/cli/[command].astro # /cli/<command>/ per CLI command
src/pages/mcp/tools/[tool].astro # /mcp/tools/<tool>/ per MCP tool
src/pages/palette-index.json.ts # Palette index: actions, CLI commands, MCP tools, events, pages
src/pages/*.ts                # social-card.png, core-onboarding.svg, pluto-events.ndjson, sitemap.xml, llms.txt, llms-full.txt
src/llms.ts                   # Every page's title and Markdown, links made absolute
src/route-data.ts             # JSON-LD, og:type, escaped titles
src/styles/custom.css         # Theme tokens, home page cards, palette and agent surfaces
public/                       # Diagrams, screenshots, icons, notebook (served as-is)
tests/                        # Vitest; tests/build.ts builds the site once first
```

## This week on ten Wikipedia pages

`docs-deploy.yml` runs daily. Before the build, `scripts/weekly-changes.ts` at the
repository root reads the ten benchmark pages from Wikipedia and writes
`apps/docs/.data/weekly-changes.json`, which is gitignored: never commit it, since
text Wikipedia hides later would stay in the history. The top of that script says
what the page quotes and what it leaves out. To see the page with real data:

```bash
bun run build                      # at the repository root
bun scripts/weekly-changes.ts      # needs access to en.wikipedia.org
cd apps/docs && bun run dev
```

Without that file the page says it has nothing to show. The tests build it from
`tests/fixtures/weekly-changes.json`, whose pages are made up.

## Documentation principles

- **Tagline**: "What changed?"
- **Boundary statement**: "Refract shows how public knowledge changes. Whether a change is true, fair, or important is for people to work out."
- **Open source framing**: "What changed?" for what Refract does. "Not included: Domain-specific decision judgment." for what Refract excludes.
- **Tone**: a person who knows the tool explaining it to someone smart. Plain words, natural sentences, exact facts. No marketing language.
- **Reader first**: say what the reader can do or will see. Keep internal detail for the reference pages.
- **Software verbs**: prefer plain ones (saves, shows, skips, checks) to human ones (remembers, knows, decides, refuses, asks).
- **CLI examples**: always use `refract` as the command name (`wikihistory` works as a backward-compat alias).

## Copy conventions

- Use `Refract` (capital R) as the project name. Always use `Refract`, never `Varia`.
- Reference packages as `@refract-org/<name>`.
- Reference the CLI as `refract` (`wikihistory` works as a backward-compat alias).
- Use `refract` as the command name in all code examples.
- Lead with "git log for public knowledge". "Deterministic observation engine" is the technical description, for pages about how it works.
- L1/L2/L3 references are legacy — prefer "deterministic" / "observation layer".

## Adding a page

Create `src/content/docs/<slug>.md` with `title` and `description` frontmatter,
then add it to the `sidebar` in `astro.config.mjs`. Link other pages by their
`.md` file and core guides by their file in the repository's `docs/`.
`llms-full.txt` picks the page up on its own; if an agent needs it to use
Refract, also list it in `LLMS_SECTIONS` in `llms.mjs`, which builds `llms.txt`.
