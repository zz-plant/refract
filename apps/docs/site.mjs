// Facts about the published site, shared by the Astro config, the routes that
// render engine files, and the tests.

export const SITE_URL =
	process.env.SITE_URL ?? "https://zz-plant.github.io/refract/";
// GitHub Pages serves this repository's site under /refract/.
export const BASE = process.env.SITE_BASE ?? "/refract/";
export const SITE_NAME = "Refract";
export const SITE_DESCRIPTION =
	"A git log for public knowledge: see how a page's sentences, citations, and structure changed, revision by revision, as data you can check.";
export const SOURCE_REPOSITORY = "https://github.com/zz-plant/refract";
// Where the docs pages live in the repository.
export const PAGES_PATH = "apps/docs/src/content/docs";

// Guides kept with the engine in the repository's docs/ and published here as
// they are, keyed by the page slug they appear at.
export const CORE_GUIDES = {
	review: "docs/review.md",
	usage: "docs/usage.md",
};

// Engine output published at the site root, keyed by its file name there.
export const CORE_ASSETS = {
	"core-onboarding.svg": "docs/examples/onboarding.svg",
	"pluto-events.ndjson": "docs/examples/pluto-events.ndjson",
};

// Files the site generates at its root rather than storing in public/.
export const GENERATED_FILES = ["llms.txt", "llms-full.txt"];

// The home page's "Try it in your browser" link: the hosted viewer opened on
// the captured Pluto events above, resolved from viewer/ to the site root.
export const PLUTO_VIEWER_LINK = "viewer/?src=../pluto-events.ndjson";

// One Open Graph card for every page, rendered at build time from the name
// and description above.
export const SOCIAL_CARD = {
	file: "social-card.png",
	alt: `${SITE_NAME}. ${SITE_DESCRIPTION}`,
};
