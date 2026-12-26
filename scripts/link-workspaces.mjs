// Links each workspace package under node_modules/@refract-org so the packages
// resolve each other without a registry install. Plain Node APIs so it runs on
// macOS, Linux and Windows.
import { mkdirSync, readdirSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const scope = join(root, "node_modules", "@refract-org");
mkdirSync(scope, { recursive: true });
for (const name of readdirSync(join(root, "packages"))) {
	const target = join(root, "packages", name);
	const link = join(scope, name);
	try {
		symlinkSync(target, link, "junction");
	} catch (error) {
		if (error?.code !== "EEXIST") throw error;
	}
}
