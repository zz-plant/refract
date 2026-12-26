import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		globals: true,
		environment: "happy-dom",
		coverage: {
			provider: "v8",
			reporter: ["text-summary", "lcov"],
			include: ["src/**/*.ts"],
			thresholds: {
				statements: 75,
				branches: 58,
				functions: 68,
				lines: 78,
			},
		},
	},
});
