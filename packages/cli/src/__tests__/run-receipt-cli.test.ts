import { execFile, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const execute = promisify(execFile);
const CLI = resolve("packages/cli/dist/src/cli.js");
const ENV = { ...process.env, REFRACT_OAUTH_CLIENT_ID: "", REFRACT_OAUTH_CLIENT_SECRET: "" };

const content = "The library provides free printing to every member throughout the year.";
const revisions = [1, 2, 3].map((id) => ({
  revid: id,
  parentid: id - 1,
  timestamp: `2025-01-0${id}T00:00:00Z`,
  size: content.length,
  slots: { main: { content: id === 1 ? content : content.replace("free", id === 2 ? "paid" : "cheap") } },
}));

describe("run receipts and progress through the compiled CLI", () => {
  let server: Server;
  let api: string;
  let dir: string;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "refract-run-receipt-"));
    server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      res.setHeader("Content-Type", "application/json");
      if (url.searchParams.get("list") === "users") {
        res.end(JSON.stringify({ query: { users: [] } }));
        return;
      }
      let selected = [...revisions];
      if (url.searchParams.get("rvdir") === "older") selected.reverse();
      selected = selected.slice(0, Number(url.searchParams.get("rvlimit") || 50));
      res.end(JSON.stringify({ query: { pages: [{ pageid: 1, title: "Library", revisions: selected }] } }));
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("port unavailable");
    api = `http://127.0.0.1:${addr.port}/w/api.php`;
  });

  afterAll(async () => {
    await new Promise<void>((done) => server.close(() => done()));
    rmSync(dir, { recursive: true, force: true });
  });

  it("writes a completed receipt and streams NDJSON steps on stderr, leaving stdout as it was", async () => {
    const receipt = join(dir, "analyze.json");
    const plain = await execute(process.execPath, [CLI, "analyze", "Library", "--api", api, "--json"], { env: ENV });
    const observed = await execute(
      process.execPath,
      [CLI, "analyze", "Library", "--api", api, "--json", "--progress", "ndjson", "--receipt", receipt],
      { env: ENV },
    );

    expect(observed.stdout).toBe(plain.stdout);
    const events = observed.stderr
      .split("\n")
      .filter((l) => l.startsWith("{"))
      .map((l) => JSON.parse(l));
    expect(events[0]).toMatchObject({ type: "run_start", command: "analyze" });
    expect(events.some((e) => e.type === "revisions" && e.page === "Library" && e.total === 3)).toBe(true);
    expect(events.at(-1)).toMatchObject({ type: "run_end", status: "ok", exitCode: 0 });

    expect(JSON.parse(readFileSync(receipt, "utf-8"))).toMatchObject({
      command: "analyze",
      status: "ok",
      stopReason: "completed",
      exitCode: 0,
      // Three from the article and three from its Talk page, which the fake wiki answers the same way.
      revisionsFetched: 6,
      api: { retries: 0 },
    });
  });

  // Windows cannot deliver SIGTERM to a child process for a graceful receipt.
  it.skipIf(process.platform === "win32")(
    "leaves an interrupted receipt when a long-running command is stopped",
    async () => {
      const receipt = join(dir, "watch.json");
      const child = spawn(process.execPath, [CLI, "watch", "Library", "--api", api, "--receipt", receipt], {
        env: ENV,
      });
      await new Promise<void>((done, fail) => {
        child.stdout.on("data", (chunk: Buffer) => {
          if (chunk.toString().includes("Watching")) done();
        });
        child.on("exit", () => fail(new Error("watch exited before it started")));
      });
      const running = JSON.parse(readFileSync(receipt, "utf-8"));
      expect(running).toMatchObject({ command: "watch", status: "running", endedAt: null });

      const exited = new Promise<number | null>((done) => child.on("exit", (code) => done(code)));
      child.kill("SIGTERM");
      expect(await exited).toBe(143);
      expect(JSON.parse(readFileSync(receipt, "utf-8"))).toMatchObject({
        status: "interrupted",
        stopReason: "signal",
        message: "stopped by SIGTERM",
        exitCode: 143,
      });
    },
  );
});
