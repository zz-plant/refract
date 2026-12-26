// The CLI version printed in the docs must match packages/cli/package.json.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findMarkdownFiles, REPO_DIR } from "./site";

const CLI_VERSION = (
	JSON.parse(
		readFileSync(join(REPO_DIR, "packages/cli/package.json"), "utf-8"),
	) as { version: string }
).version;

describe("docs CLI version references", () => {
	it("names the current CLI version everywhere a version is printed", async () => {
		const mismatches: string[] = [];
		for (const file of await findMarkdownFiles()) {
			const text = readFileSync(file, "utf-8");
			for (const match of text.matchAll(
				/(?:@refract-org\/cli@|CLI(?: version)? )(\d+\.\d+\.\d+)/g,
			)) {
				if (match[1] !== CLI_VERSION) {
					mismatches.push(
						`${file.replace(`${REPO_DIR}/`, "")}: ${match[0]} (expected ${CLI_VERSION})`,
					);
				}
			}
		}
		expect(mismatches).toEqual([]);
	});
});
