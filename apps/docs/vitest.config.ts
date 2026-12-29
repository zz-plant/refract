import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
export default defineConfig({
	resolve: {
		// Refract's packages from their source, as the site's build reads them (try-page.mjs).
		alias: [
			{
				find: /^@refract-org\/([a-z-]+)$/,
				replacement: fileURLToPath(
					new URL("../../packages/$1/src/index.ts", import.meta.url),
				),
			},
		],
	},
	test: {
		globalSetup: ["tests/build.ts"],
		include: ["tests/**/*.test.ts"],
	},
});
