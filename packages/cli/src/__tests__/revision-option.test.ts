import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { parseRevisionId } from "../revision-option.js";

const execute = promisify(execFile);

describe("parseRevisionId", () => {
  it("reads a positive integer", () => {
    expect(parseRevisionId("1389622666")).toBe(1389622666);
    expect(parseRevisionId(" 42 ")).toBe(42);
  });

  it("refuses a date instead of reading its year as a revision ID", () => {
    expect(() => parseRevisionId("2026-10-01")).toThrow(/looks like a date/);
  });

  it.each(["", "0", "-5", "12abc", "1.5", "1e9", "0x10", "99999999999999999999"])("refuses %j", (value) => {
    expect(() => parseRevisionId(value)).toThrow(/Use a revision ID/);
  });
});

describe("revision options on the compiled CLI", () => {
  const cli = (...args: string[]) =>
    execute(process.execPath, [resolve("packages/cli/dist/src/cli.js"), ...args], {
      env: { ...process.env, REFRACT_OAUTH_CLIENT_ID: "", REFRACT_OAUTH_CLIENT_SECRET: "" },
    });

  // Fails before any request: the API URL is never reached.
  it.each([
    ["claim", "Earth", "--text", "planet", "--from", "2026-10-01"],
    ["field", "Earth", "--param", "result", "--to", "2026-10-01"],
    ["export", "Earth", "--from", "2026-10-01"],
    ["analyze", "Earth", "--from", "2026-10-01"],
    ["drift", "Earth", "--from-revision", "2026-10-01"],
    ["explore", "Earth", "--no-open", "--from", "2026-10-01"],
    ["review", "Earth", "--from", "2026-10-01"],
  ])("%s refuses a date", async (...args) => {
    const run = cli(...args, "--api", "http://127.0.0.1:9/w/api.php");
    await expect(run).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringMatching(/Use a revision ID.*looks like a date/s),
    });
  });
});
