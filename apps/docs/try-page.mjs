// Lets the site's browser scripts import Refract's own packages, for the page
// that runs them on a Wikipedia page (src/pages/try.astro). They are read from
// their source, so the site builds without building the packages first, and
// node:crypto is swapped for the part of it they use.
import { fileURLToPath } from "node:url";

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

export function tryPage() {
	return {
		name: "refract-try-page",
		enforce: "pre",
		resolveId(id, _importer, options) {
			const name = id.match(/^@refract-org\/(analyzers|evidence-graph)$/)?.[1];
			if (name) return path(`../../packages/${name}/src/index.ts`);
			if (id === "node:crypto" && !options?.ssr)
				return path("./src/scripts/browser-crypto.ts");
		},
	};
}
