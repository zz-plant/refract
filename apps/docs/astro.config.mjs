import { fileURLToPath } from "node:url";
import { satteri } from "@astrojs/markdown-satteri";
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import { siteLinks } from "./links.mjs";
import {
	BASE,
	SITE_DESCRIPTION,
	SITE_NAME,
	SITE_URL,
	SOCIAL_CARD,
	SOURCE_REPOSITORY,
} from "./site.mjs";
import { CARD_HEIGHT, CARD_WIDTH } from "./social-card.mjs";
import { tryPage } from "./try-page.mjs";
import { viewer } from "./viewer.mjs";

const docsDir = fileURLToPath(new URL("./src/content/docs", import.meta.url));
const repoDir = fileURLToPath(new URL("../..", import.meta.url));

const page = (label, slug, badge) => ({
	label,
	slug,
	...(badge ? { badge: { text: badge, variant: "default" } } : {}),
});
// The core guides are rendered by src/pages/[guide].astro, and this week's
// changes by src/pages/this-week.astro, not the docs collection, so the sidebar
// links to their routes.
const guide = (label, slug) => ({ label, link: `/${slug}/` });

export default defineConfig({
	site: new URL(SITE_URL).origin,
	base: BASE,
	trailingSlash: "always",
	markdown: {
		processor: satteri({
			// Straight quotes stay straight: the pages quote commands, flags and
			// event text that readers copy.
			features: { smartPunctuation: false },
			mdastPlugins: [siteLinks({ docsDir, repoDir })],
		}),
	},
	vite: { plugins: [tryPage()] },
	integrations: [
		// The browser-only viewer from apps/ui, published at viewer/.
		viewer(),
		starlight({
			title: SITE_NAME,
			description: SITE_DESCRIPTION,
			titleDelimiter: "—",
			logo: { src: "../../assets/brand/refract-mark.svg" },
			favicon: "/favicon.svg",
			head: [
				{
					tag: "link",
					attrs: { rel: "icon", href: `${BASE}favicon.ico`, sizes: "32x32" },
				},
				{
					tag: "link",
					attrs: {
						rel: "apple-touch-icon",
						href: `${BASE}apple-touch-icon.png`,
					},
				},
				{
					tag: "link",
					attrs: { rel: "manifest", href: `${BASE}site.webmanifest` },
				},
				{
					tag: "meta",
					attrs: {
						property: "og:image",
						content: `${SITE_URL}${SOCIAL_CARD.file}`,
					},
				},
				{
					tag: "meta",
					attrs: { property: "og:image:width", content: String(CARD_WIDTH) },
				},
				{
					tag: "meta",
					attrs: { property: "og:image:height", content: String(CARD_HEIGHT) },
				},
				{
					tag: "meta",
					attrs: { property: "og:image:alt", content: SOCIAL_CARD.alt },
				},
				{
					tag: "meta",
					attrs: { name: "color-scheme", content: "dark light" },
				},
				{
					tag: "meta",
					attrs: {
						name: "theme-color",
						content: "#07090f",
						media: "(prefers-color-scheme: dark)",
					},
				},
				{
					tag: "meta",
					attrs: {
						name: "theme-color",
						content: "#ffffff",
						media: "(prefers-color-scheme: light)",
					},
				},
				{
					tag: "meta",
					attrs: { name: "apple-mobile-web-app-title", content: SITE_NAME },
				},
				{
					tag: "meta",
					attrs: { name: "application-name", content: SITE_NAME },
				},
				{
					tag: "meta",
					attrs: { name: "format-detection", content: "telephone=no" },
				},
				{
					tag: "link",
					attrs: {
						rel: "alternate",
						type: "application/rss+xml",
						title: `${SITE_NAME} changelog`,
						href: `${SITE_URL}feed.xml`,
					},
				},
			],
			social: [
				{ icon: "github", label: "GitHub", href: SOURCE_REPOSITORY },
				{
					icon: "npm",
					label: "npm packages",
					href: "https://www.npmjs.com/org/refract-org",
				},
			],
			editLink: { baseUrl: `${SOURCE_REPOSITORY}/edit/main/apps/docs/` },
			customCss: ["./src/styles/custom.css"],
			routeMiddleware: "./src/route-data.ts",
			components: {
				PageFrame: "./src/components/PageFrame.astro",
				Footer: "./src/components/Footer.astro",
			},
			sidebar: [
				{
					label: "Getting started",
					items: [
						page("Why Refract", "why-refract"),
						page("Compare to alternatives", "compare"),
						page("Demo", "demo"),
						guide("Try it on a Wikipedia page", "try"),
						guide("This week on Wikipedia", "this-week"),
						page("Quick start", "quickstart"),
						page("Inicio rápido (español)", "es/quickstart"),
						guide("Review changes to wiki pages you rely on", "review"),
						guide("History ranges and output", "usage"),
						page("Common events", "quickstart-events"),
						page("Complete workflow", "complete-workflow"),
						page("Install", "install"),
						page("Compatibility", "compatibility"),
						page("Concepts", "concepts"),
					],
				},
				{
					label: "Reference",
					items: [
						page("CLI", "cli"),
						page("SDK / packages", "sdk"),
						page("API: evidence-graph", "api/evidence-graph"),
						page("API: ingestion", "api/ingestion"),
						page("API: analyzers", "api/analyzers"),
						page("Event schema", "schema"),
						page("Event taxonomy", "events"),
						page("Temporal model", "temporal-model"),
						page("Depth levels", "depth"),
						page("Bundles & manifests", "bundle-manifest"),
						page("Evaluation", "eval"),
					],
				},
				{
					label: "Integration",
					items: [
						page("Integrations overview", "integrations"),
						page("Downstream integration", "downstream"),
						page("Agents guide", "agents"),
						page("MCP / AI agents", "mcp"),
						page("Python SDK", "python-sdk"),
						page("Refract UI", "visualizer"),
						page("Embed & develop the viewer", "visualizer-develop"),
						page("Analytics with DuckDB", "analytics"),
						page("Notebooks", "notebooks"),
						page("Cron monitoring", "cron"),
					],
				},
				{
					label: "Tutorials",
					collapsed: true,
					items: [
						page(
							"Wikipedia history",
							"tutorials/wikipedia-history",
							"Research",
						),
						page("Fandom canon", "tutorials/fandom-canon", "Research"),
						page("Citation churn", "tutorials/citation-churn", "Research"),
						page("Dispute timeline", "tutorials/dispute-timeline", "Research"),
						page("Cross-wiki diff", "tutorials/cross-wiki-diff", "Research"),
						page("Refract UI", "tutorials/refract-ui", "Tool"),
						page(
							"Combat revisionism",
							"tutorials/combating-revisionism",
							"Research",
						),
						page("RAG provenance", "tutorials/rag-provenance", "Code"),
						page("MCP agent", "tutorials/mcp-agent", "Agents"),
						page("Remote MCP server", "tutorials/remote-mcp", "Agents"),
						page(
							"Scheduled monitoring",
							"tutorials/scheduled-monitoring",
							"Ops",
						),
						page("Python SDK notebook", "tutorials/python-sdk", "Code"),
						page("BYO-inference", "tutorials/byo-inference", "Code"),
						page("Custom analyzer", "tutorials/custom-analyzer", "Code"),
						page("Custom eval labels", "tutorials/custom-eval", "Code"),
						page("Private wikis", "tutorials/private-wiki", "Ops"),
						page("Non-English wikis", "tutorials/non-english", "Research"),
						page("Summarization", "tutorials/summarization", "Code"),
						page("Custom adapter", "tutorials/custom-adapter", "Code"),
						page("Model evaluation", "tutorials/model-evaluation", "Code"),
					],
				},
				{
					label: "Appendix",
					items: [
						page("Glossary", "glossary"),
						page("FAQ", "faq"),
						page("Interpreting output", "interpretation"),
						page("Security", "security"),
						page("Boundary", "boundary"),
						page("Frontier use cases", "frontier-use-cases"),
					],
				},
				{
					label: "Contributing",
					collapsed: true,
					items: [
						page("Contributing to docs", "contributing-docs"),
						page("Architecture decisions", "architecture-decisions"),
						page("Naming conventions", "naming"),
					],
				},
			],
		}),
	],
});
