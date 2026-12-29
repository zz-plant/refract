import { describe, expect, it } from "vitest";
import { windowsChecksum, wingetManifest } from "../winget-manifest.js";

const HASH = "db7ff9bc03f9c59b665faebdd8cb78de77ca336633916bdb9e89c8a2ce90cccf";
const checksums = `${"0".repeat(64)}  refract-linux-x64\n${HASH}  refract-windows-x64.exe\n`;

describe("wingetManifest", () => {
  const files = wingetManifest({ version: "1.2.3", date: "2026-12-28", checksums });

  it("writes the three files winget-pkgs asks for, all for the same version", () => {
    expect(Object.keys(files)).toEqual([
      "Refract.Refract.yaml",
      "Refract.Refract.installer.yaml",
      "Refract.Refract.locale.en-US.yaml",
    ]);
    for (const text of Object.values(files)) {
      expect(text).toContain("PackageIdentifier: Refract.Refract\nPackageVersion: 1.2.3\n");
      expect(text).toMatch(/ManifestVersion: 1\.10\.0\n$/);
    }
  });

  it("points at that release's Windows binary, with its checksum, as the refract command", () => {
    const installer = files["Refract.Refract.installer.yaml"];
    expect(installer).toContain(
      "InstallerUrl: https://github.com/zz-plant/refract/releases/download/v1.2.3/refract-windows-x64.exe",
    );
    expect(installer).toContain(`InstallerSha256: ${HASH.toUpperCase()}`);
    expect(installer).toContain("InstallerType: portable\nCommands:\n- refract\n");
  });

  it("refuses a version that isn't a release", () => {
    expect(() => wingetManifest({ version: "v1.2", date: "2026-12-28", checksums })).toThrow(/Not a release/);
  });
});

describe("windowsChecksum", () => {
  it("fails when the release has no Windows binary", () => {
    expect(() => windowsChecksum(`${HASH}  refract-linux-x64\n`)).toThrow(/no checksum/);
  });
});
