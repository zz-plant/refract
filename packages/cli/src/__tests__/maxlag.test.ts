import { execFile } from "node:child_process";
import { createServer, type Server } from "node:http";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { maxlagFrom } from "../index.js";

const execute = promisify(execFile);

describe("maxlagFrom", () => {
  it("is 5 seconds unless given, and nothing for off", () => {
    expect([undefined, "", "8", "off", " OFF "].map(maxlagFrom)).toEqual([5, 5, 8, undefined, undefined]);
  });

  it.each(["0", "-1", "soon"])("refuses %s", (given) => {
    expect(() => maxlagFrom(given)).toThrow(/--maxlag/);
  });
});

describe("maxlag through the compiled CLI", () => {
  let server: Server;
  let api: string;
  let seen: (string | null)[] = [];
  let refusals = 0;

  beforeAll(async () => {
    server = createServer((req, res) => {
      const { searchParams } = new URL(req.url ?? "/", "http://localhost");
      seen.push(searchParams.get("maxlag"));
      res.setHeader("Content-Type", "application/json");
      if (refusals > 0 && searchParams.has("maxlag")) {
        refusals--;
        res.setHeader("Retry-After", "0");
        res.end(JSON.stringify({ error: { code: "maxlag", info: "Waiting for a database server" } }));
        return;
      }
      res.end(
        JSON.stringify({ query: { exturlusage: [{ pageid: 1, ns: 0, title: "Library", url: "https://a.example" }] } }),
      );
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("port unavailable");
    api = `http://127.0.0.1:${address.port}/w/api.php`;
  });
  afterAll(() => new Promise<void>((done) => server.close(() => done())));

  const cli = async (args: string[], env: Record<string, string> = {}) => {
    seen = [];
    return execute(
      process.execPath,
      [resolve("packages/cli/dist/src/cli.js"), "linksearch", "a.example", "--api", api, ...args],
      {
        env: { ...process.env, REFRACT_MAXLAG: "", ...env },
      },
    );
  };

  it("is sent by default, set by the flag or the environment, and left out when off", async () => {
    await cli([]);
    expect(seen).toEqual(["5"]);
    await cli(["--maxlag", "9"], { REFRACT_MAXLAG: "2" });
    expect(seen).toEqual(["9"]);
    await cli([], { REFRACT_MAXLAG: "off" });
    expect(seen).toEqual([null]);
  });

  it("waits out a refusal and then finishes", async () => {
    refusals = 1;
    const { stdout, stderr } = await cli([]);
    expect(stdout).toBe("Library\n");
    expect(stderr).toContain("is lagged; waiting 5000ms");
    expect(seen).toEqual(["5", "5"]);
  }, 20_000);
});
