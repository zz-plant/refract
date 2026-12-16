import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MediaWikiClient } from "../mediawiki-client.js";
import { RateLimiter } from "../rate-limiter.js";
import { emitRunEvent, hasRunEventListeners, onRunEvent, type RunEvent } from "../run-events.js";

function jsonResponse(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { "content-type": "application/json", ...init.headers },
  });
}

function revisionsPage(revids: number[], continueToken?: string) {
  return {
    query: {
      pages: [
        {
          pageid: 7,
          title: "Test",
          revisions: revids.map((revid) => ({
            revid,
            parentid: revid - 1,
            timestamp: `2026-01-${String(revid).padStart(2, "0")}T00:00:00Z`,
            comment: "",
            size: 10,
            slots: { main: { content: `r${revid}` } },
          })),
        },
      ],
    },
    ...(continueToken ? { continue: { rvcontinue: continueToken } } : {}),
  };
}

describe("run events", () => {
  it("reaches a listener until it unsubscribes, stamped with the time", () => {
    const seen: RunEvent[] = [];
    const stop = onRunEvent((e) => seen.push(e));
    expect(hasRunEventListeners()).toBe(true);
    emitRunEvent({ type: "page_start", page: "A" });
    stop();
    emitRunEvent({ type: "page_start", page: "B" });
    expect(seen.map((e) => e.type === "page_start" && e.page)).toEqual(["A"]);
    expect(Number.isFinite(Date.parse(seen[0].at))).toBe(true);
    expect(hasRunEventListeners()).toBe(false);
  });

  it("keeps going when a listener throws", () => {
    const seen: string[] = [];
    const stopBad = onRunEvent(() => {
      throw new Error("listener broke");
    });
    const stopGood = onRunEvent((e) => seen.push(e.type));
    expect(() => emitRunEvent({ type: "page_start", page: "A" })).not.toThrow();
    stopBad();
    stopGood();
    expect(seen).toEqual(["page_start"]);
  });
});

describe("RateLimiter.acquire", () => {
  it("resolves with how long it waited for its slot", async () => {
    vi.useFakeTimers();
    try {
      const limiter = new RateLimiter(500);
      expect(await limiter.acquire()).toBe(0);
      const second = limiter.acquire();
      await vi.advanceTimersByTimeAsync(500);
      expect(await second).toBeGreaterThanOrEqual(499);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("MediaWikiClient run events", () => {
  let client: MediaWikiClient;
  let seen: RunEvent[];
  let stop: () => void;

  beforeEach(() => {
    client = new MediaWikiClient({ apiUrl: "https://wiki.example/w/api.php", minDelayMs: 0 });
    (client as unknown as { sleep: () => Promise<void> }).sleep = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
    seen = [];
    stop = onRunEvent((e) => seen.push(e));
  });

  afterEach(() => {
    stop();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reports each request and each batch of revisions as it arrives", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(revisionsPage([1, 2], "2|3")))
        .mockResolvedValueOnce(jsonResponse(revisionsPage([3]))),
    );

    await client.fetchRevisions("Test");

    expect(seen.map(({ at: _at, ...e }) => e)).toEqual([
      { type: "request", host: "wiki.example", queuedMs: 0 },
      { type: "revisions", page: "Test", fetched: 2, total: 2, more: true },
      { type: "request", host: "wiki.example", queuedMs: 0 },
      { type: "revisions", page: "Test", fetched: 1, total: 3, more: false },
    ]);
  });

  it("counts a batch only up to the limit and says no more is coming", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(jsonResponse(revisionsPage([1, 2, 3], "3|4"))));

    await client.fetchRevisions("Test", { limit: 2 });

    expect(seen.filter((e) => e.type === "revisions").map(({ at: _at, ...e }) => e)).toEqual([
      { type: "revisions", page: "Test", fetched: 2, total: 2, more: false },
    ]);
  });

  it("reports a retry with its reason and wait, beside the line it already printed", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(new Response("busy", { status: 429, headers: { "Retry-After": "3" } }))
        .mockResolvedValueOnce(
          jsonResponse({ error: { code: "maxlag", info: "lagged" } }, { headers: { "Retry-After": "2" } }),
        )
        .mockResolvedValueOnce(jsonResponse(revisionsPage([1]))),
    );

    await client.fetchRevisions("Test");

    expect(seen.filter((e) => e.type === "retry").map(({ at: _at, ...e }) => e)).toEqual([
      { type: "retry", host: "wiki.example", attempt: 2, maxAttempts: 3, reason: "status 429", waitMs: 3000 },
      { type: "retry", host: "wiki.example", attempt: 2, maxAttempts: 3, reason: "API error maxlag", waitMs: 2000 },
    ]);
    // The line on stderr is unchanged.
    expect(console.error).toHaveBeenCalledWith("refract: retrying request (attempt 2/3, status 429, wait 3000ms)...");
  });

  it("never puts the request's query in an event", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(jsonResponse(revisionsPage([1]))));
    await client.fetchRevisions("Secret title");
    const request = seen.find((e) => e.type === "request");
    expect(JSON.stringify(request)).not.toContain("Secret");
  });
});
