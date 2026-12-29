/**
 * Writes the winget manifest for a release's Windows binary, ready for `winget validate` and a pull
 * request to microsoft/winget-pkgs. The runbook has the steps: docs/runbooks/release-and-rollback.md.
 *
 *   bun scripts/winget-manifest.ts [output directory] [version]
 *
 * The version is the one in packages/cli/package.json unless given. The checksum and the date come from
 * the release on GitHub, so the release has to exist.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const REPOSITORY = "https://github.com/zz-plant/refract";
const BINARY = "refract-windows-x64.exe";

export const PACKAGE_ID = "Refract.Refract";
const SCHEMA_VERSION = "1.10.0";

export interface WingetRelease {
  version: string;
  /** The day the release came out, as YYYY-MM-DD. */
  date: string;
  /** The release's SHA256SUMS file. */
  checksums: string;
}

/** The checksum of the Windows binary, in the capitals winget writes. */
export function windowsChecksum(checksums: string): string {
  for (const line of checksums.split("\n")) {
    const [hash, file] = line.trim().split(/\s+\*?/);
    if (file === BINARY && /^[0-9a-f]{64}$/i.test(hash)) return hash.toUpperCase();
  }
  throw new Error(`SHA256SUMS has no checksum for ${BINARY}`);
}

function manifest(type: "version" | "installer" | "defaultLocale", version: string, body: string): string {
  return `# yaml-language-server: $schema=https://aka.ms/winget-manifest.${type}.${SCHEMA_VERSION}.schema.json

PackageIdentifier: ${PACKAGE_ID}
PackageVersion: ${version}
${body}
ManifestType: ${type}
ManifestVersion: ${SCHEMA_VERSION}
`;
}

/** The three files of a winget manifest, by name. */
export function wingetManifest({ version, date, checksums }: WingetRelease): Record<string, string> {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Not a release version: ${version}`);
  return {
    [`${PACKAGE_ID}.yaml`]: manifest("version", version, "DefaultLocale: en-US"),
    [`${PACKAGE_ID}.installer.yaml`]: manifest(
      "installer",
      version,
      `InstallerType: portable
Commands:
- refract
ReleaseDate: ${date}
Installers:
- Architecture: x64
  InstallerUrl: ${REPOSITORY}/releases/download/v${version}/${BINARY}
  InstallerSha256: ${windowsChecksum(checksums)}`,
    ),
    [`${PACKAGE_ID}.locale.en-US.yaml`]: manifest(
      "defaultLocale",
      version,
      `PackageLocale: en-US
Publisher: Refract
PublisherUrl: ${REPOSITORY}
PublisherSupportUrl: ${REPOSITORY}/issues
PackageName: Refract
PackageUrl: https://zz-plant.github.io/refract/
License: AGPL-3.0-only
LicenseUrl: ${REPOSITORY}/blob/v${version}/LICENSE
ShortDescription: See how a Wikipedia or MediaWiki page's sentences, citations and structure changed, revision by revision.
Moniker: refract
Tags:
- cli
- mcp
- mediawiki
- provenance
- revision-history
- wikipedia
ReleaseNotesUrl: ${REPOSITORY}/releases/tag/v${version}`,
    ),
  };
}

async function read(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response;
}

if (import.meta.main) {
  const cli = JSON.parse(readFileSync(join(ROOT, "packages/cli/package.json"), "utf8")) as { version: string };
  const [out = "winget", version = cli.version] = process.argv.slice(2);
  const download = await read(`${REPOSITORY}/releases/download/v${version}/SHA256SUMS`);
  const files = wingetManifest({
    version,
    // The checksums are written once, when the release's binaries are uploaded.
    date: new Date(download.headers.get("last-modified") ?? "").toISOString().slice(0, 10),
    checksums: await download.text(),
  });
  // The path winget-pkgs keeps a package under.
  const dir = resolve(out, "manifests", "r", ...PACKAGE_ID.split("."), version);
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  console.log(dir);
}
