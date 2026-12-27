import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import {
  computeFullHistoryTelemetry,
  MediaWikiClient,
  type RevisionMetadata,
  retryAfterMs,
  selectLongitudinalRevisions,
} from "../mediawiki-client.js";
import { setRunTraceId } from "../run-events.js";
import {
  DEFAULT_USER_AGENT,
  defaultUserAgent,
  isWikimediaUrl,
  lagSince,
  MAXLAG_PATIENCE_MS,
  setDefaultMaxlag,
  setDefaultUserAgent,
  WIKIMEDIA_MAX_CONCURRENT,
  WIKIMEDIA_REQUESTS_PER_MINUTE,
} from "../wikimedia.js";

const MOCK_PROTECT_RESPONSE = {
  query: {
    logevents: [
      {
        logid: 100,
        title: "Test",
        timestamp: "2026-01-15T00:00:00Z",
        comment: "semi-protected",
        action: "protect",
      },
      {
        logid: 101,
        title: "Test",
        timestamp: "2026-02-01T00:00:00Z",
        comment: "extended",
        action: "modify",
      },
    ],
  },
};

const MOCK_EMPTY_RESPONSE = { query: { logevents: [] } };

const MOCK_PAGE_INFO_RESPONSE = {
  query: {
    pages: {
      "100": {
        pageid: 100,
        title: "Test",
        revisions: [
          {
            revid: 1,
            parentid: 0,
            timestamp: "2026-01-01T00:00:00Z",
            comment: "first",
            size: 100,
          },
        ],
      },
    },
  },
};

describe("MediaWikiClient", () => {
  let client: MediaWikiClient;

  beforeEach(() => {
    vi.useFakeTimers();
    client = new MediaWikiClient({ apiUrl: "https://en.wikipedia.org/w/api.php", minDelayMs: 0 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("fetchProtectionLogs returns parsed logs", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(MOCK_PROTECT_RESPONSE),
    });
    vi.stubGlobal("fetch", mockFetch);

    const logs = await client.fetchProtectionLogs("Test");
    expect(logs).toHaveLength(2);
    expect(logs[0].logId).toBe(100);
    expect(logs[0].action).toBe("protect");
    expect(logs[1].logId).toBe(101);
    expect(logs[1].action).toBe("modify");
  });

  it("fetchProtectionLogs returns empty for no logs", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(MOCK_EMPTY_RESPONSE),
    });
    vi.stubGlobal("fetch", mockFetch);

    const logs = await client.fetchProtectionLogs("Nonexistent");
    expect(logs).toEqual([]);
  });

  it("revisions async iterator yields revisions", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(MOCK_PAGE_INFO_RESPONSE),
    });
    vi.stubGlobal("fetch", mockFetch);

    const results: Array<{ revId: number }> = [];
    for await (const rev of client.revisions("Test", { limit: 1 })) {
      results.push(rev);
    }
    expect(results).toHaveLength(1);
    expect(results[0].revId).toBe(1);
  });

  it("revisions returns empty when page is missing", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ query: { pages: { "-1": { missing: "" } } } }),
    });
    vi.stubGlobal("fetch", mockFetch);

    const revs: Array<{ revId: number }> = [];
    for await (const rev of client.revisions("MissingPage", { limit: 1 })) {
      revs.push(rev);
    }
    expect(revs).toEqual([]);
  });
});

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

describe("MediaWikiClient failure handling", () => {
  let client: MediaWikiClient;
  let sleep: Mock<(ms: number) => Promise<void>>;

  beforeEach(() => {
    client = new MediaWikiClient({ apiUrl: "https://wiki.example/w/api.php", minDelayMs: 0 });
    // Waits are asserted, not taken.
    sleep = vi.fn(async () => {});
    (client as unknown as { sleep: typeof sleep }).sleep = sleep;
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("throws an API error from a 200 body instead of returning the pages read so far", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(revisionsPage([1, 2], "2|3")))
      .mockResolvedValueOnce(jsonResponse({ error: { code: "badcontinue", info: "Invalid continue param." } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(client.fetchRevisions("Test")).rejects.toMatchObject({
      name: "MediaWikiApiError",
      code: "badcontinue",
    });
  });

  it("retries a maxlag refusal after the server's Retry-After, then returns the data", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: "maxlag", info: "Waiting for a database server: 6 seconds lagged." } },
          { headers: { "Retry-After": "5" } },
        ),
      )
      .mockResolvedValueOnce(jsonResponse(revisionsPage([1, 2])));
    vi.stubGlobal("fetch", fetchMock);

    const revisions = await client.fetchRevisions("Test");

    expect(revisions.map((r) => r.revId)).toEqual([1, 2]);
    expect(sleep).toHaveBeenCalledWith(5000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives up on a maxlag refusal that never clears", async () => {
    const lagged = () =>
      jsonResponse({ error: { code: "maxlag", info: "lagged" } }, { headers: { "Retry-After": "1" } });
    const fetchMock = vi.fn().mockImplementation(async () => lagged());
    vi.stubGlobal("fetch", fetchMock);

    await expect(client.fetchRevisions("Test")).rejects.toMatchObject({ code: "maxlag" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("sends maxlag when configured", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(revisionsPage([1])));
    vi.stubGlobal("fetch", fetchMock);
    const polite = new MediaWikiClient({ apiUrl: "https://wiki.example/w/api.php", minDelayMs: 0, maxlag: 5 });

    await polite.fetchRevisions("Test");

    expect(new URL(fetchMock.mock.calls[0][0] as string).searchParams.get("maxlag")).toBe("5");
  });

  describe("a maxlag from setDefaultMaxlag", () => {
    const API = "https://lagged.example/w/api.php";
    const lagged = (retryAfter = "5") =>
      jsonResponse({ error: { code: "maxlag", info: "lagged" } }, { headers: { "Retry-After": retryAfter } });
    const maxlagOf = (call: unknown[]) => new URL(call[0] as string).searchParams.get("maxlag");
    let patient: MediaWikiClient;

    beforeEach(() => {
      // Sleeping is mocked, so the clock moves only by what the client says it waits.
      vi.useFakeTimers({ toFake: ["Date"] });
      setDefaultMaxlag(5);
      patient = new MediaWikiClient({ apiUrl: API, minDelayMs: 0 });
      (patient as unknown as { sleep: (ms: number) => Promise<void> }).sleep = async (ms) => {
        sleep(ms);
        vi.setSystemTime(Date.now() + ms);
      };
    });
    afterEach(() => {
      setDefaultMaxlag(undefined);
      lagSince.clear();
      vi.useRealTimers();
    });

    it("is sent by clients made after it, and gives way to a client's own", async () => {
      const fetchMock = vi.fn().mockImplementation(async () => jsonResponse(revisionsPage([1])));
      vi.stubGlobal("fetch", fetchMock);
      await patient.fetchRevisions("Test");
      await new MediaWikiClient({ apiUrl: API, minDelayMs: 0, maxlag: 9 }).fetchRevisions("Test");
      setDefaultMaxlag(undefined);
      await new MediaWikiClient({ apiUrl: API, minDelayMs: 0 }).fetchRevisions("Test");
      expect(fetchMock.mock.calls.map(maxlagOf)).toEqual(["5", "9", null]);
    });

    it("waits out more refusals than the three that end other retries", async () => {
      const fetchMock = vi.fn();
      for (let i = 0; i < 6; i++) fetchMock.mockResolvedValueOnce(lagged());
      fetchMock.mockResolvedValueOnce(jsonResponse(revisionsPage([1])));
      vi.stubGlobal("fetch", fetchMock);
      expect(await patient.fetchRevisions("Test")).toHaveLength(1);
      expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([5000, 10000, 15000, 20000, 25000, 30000]);
      expect(fetchMock.mock.calls.map(maxlagOf)).toEqual(Array(7).fill("5"));
    });

    it("goes on without maxlag once its patience ends, so lag that never clears fails nothing", async () => {
      const fetchMock = vi
        .fn()
        .mockImplementation(async (url: string) =>
          new URL(url).searchParams.has("maxlag") ? lagged() : jsonResponse(revisionsPage([1])),
        );
      vi.stubGlobal("fetch", fetchMock);
      const start = Date.now();
      expect(await patient.fetchRevisions("Test")).toHaveLength(1);
      expect(Date.now() - start).toBeLessThanOrEqual(MAXLAG_PATIENCE_MS);
      expect(maxlagOf(fetchMock.mock.calls.at(-1) as unknown[])).toBeNull();

      // The stretch of patience is shared: the next page asks once, and does not wait it out again.
      fetchMock.mockClear();
      sleep.mockClear();
      const next = new MediaWikiClient({ apiUrl: API, minDelayMs: 0 });
      expect(await next.fetchRevisions("Other")).toHaveLength(1);
      expect(fetchMock.mock.calls.map(maxlagOf)).toEqual(["5", null]);
      expect(sleep).not.toHaveBeenCalled();
    });

    it("is patient afresh after a request the wiki accepted", async () => {
      lagSince.set("lagged.example", Date.now() - 2 * MAXLAG_PATIENCE_MS);
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(revisionsPage([1])))
        .mockResolvedValueOnce(lagged())
        .mockResolvedValueOnce(jsonResponse(revisionsPage([1])));
      vi.stubGlobal("fetch", fetchMock);
      await patient.fetchRevisions("Test");
      await patient.fetchRevisions("Test");
      expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([5000]);
    });

    it("leaves the other retries their own three attempts", async () => {
      const busy = () => jsonResponse({ error: { code: "ratelimited", info: "slow down" } });
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(lagged())
        .mockResolvedValueOnce(lagged())
        .mockImplementation(async () => busy());
      vi.stubGlobal("fetch", fetchMock);
      await expect(patient.fetchRevisions("Test")).rejects.toMatchObject({ code: "ratelimited" });
      expect(fetchMock).toHaveBeenCalledTimes(5);
    });

    it("refuses a lag of less than a second", () => {
      expect(() => setDefaultMaxlag(0)).toThrow(RangeError);
    });
  });

  it("honours an HTTP-date Retry-After on a 503", async () => {
    // An HTTP-date has one-second resolution, so the wait lands a little under 7s.
    const retryAt = new Date(Date.now() + 7000).toUTCString();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("unavailable", { status: 503, headers: { "Retry-After": retryAt } }))
      .mockResolvedValueOnce(jsonResponse(revisionsPage([1])));
    vi.stubGlobal("fetch", fetchMock);

    const revisions = await client.fetchRevisions("Test");

    expect(revisions).toHaveLength(1);
    const waited = sleep.mock.calls[0][0] as number;
    expect(waited).toBeGreaterThan(5000);
    expect(waited).toBeLessThanOrEqual(7000);
  });

  it("retries a dropped connection instead of ending the run", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(jsonResponse(revisionsPage([1])));
    vi.stubGlobal("fetch", fetchMock);

    const revisions = await client.fetchRevisions("Test");

    expect(revisions).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries the title, section and moment lookups as it does every other request", async () => {
    const lagged = () =>
      jsonResponse({ error: { code: "maxlag", info: "lagged" } }, { headers: { "Retry-After": "2" } });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(lagged())
      .mockResolvedValueOnce(jsonResponse({ query: { pages: [{ pageid: 7, ns: 0, title: "Test" }] } }))
      .mockResolvedValueOnce(new Response("busy", { status: 429, headers: { "Retry-After": "3" } }))
      .mockResolvedValueOnce(jsonResponse(revisionsPage([1])))
      .mockResolvedValueOnce(lagged())
      .mockResolvedValueOnce(jsonResponse(revisionsPage([1])))
      .mockResolvedValueOnce(jsonResponse(revisionsPage([2])));
    vi.stubGlobal("fetch", fetchMock);

    expect(await client.resolveTitle("Test")).toEqual({ pageId: 7, title: "Test", ns: 0 });
    expect(await client.fetchSections([1], 0)).toEqual(new Map([[1, "r1"]]));
    const at = await client.revisionAt("Test", "2026-01-01T12:00:00Z", { around: 1 });
    expect([at.revision?.revId, at.after.map((m) => m.revId)]).toEqual([1, [2]]);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([2000, 3000, 2000]);
  });

  it("waits five seconds after a 429 that names no wait", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("busy", { status: 429 }))
      .mockResolvedValueOnce(jsonResponse(revisionsPage([1])));
    vi.stubGlobal("fetch", fetchMock);

    expect(await client.fetchRevisions("Test")).toHaveLength(1);
    // Wikimedia asks for at least five seconds; one second was refused again.
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([5000]);
  });

  it("returns no more revisions than the limit when a page overshoots it", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(revisionsPage([1, 2, 3], "3|4")))
      .mockResolvedValueOnce(jsonResponse(revisionsPage([4, 5, 6], "6|7")));
    vi.stubGlobal("fetch", fetchMock);

    const revisions = await client.fetchRevisions("Test", { limit: 4 });

    expect(revisions.map((r) => r.revId)).toEqual([1, 2, 3, 4]);
  });

  it("asks for the protection log's ids, titles and timestamps, and reads the level from details", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        query: {
          logevents: [
            {
              logid: 55,
              title: "Test",
              timestamp: "2026-03-01T00:00:00Z",
              comment: "vandalism",
              type: "protect",
              action: "protect",
              params: { details: [{ type: "edit", level: "autoconfirmed", expiry: "infinite" }] },
            },
          ],
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const logs = await client.fetchProtectionLogs("Test");

    const leprop = new URL(fetchMock.mock.calls[0][0] as string).searchParams.get("leprop")?.split("|");
    expect(leprop).toEqual(expect.arrayContaining(["ids", "title", "timestamp", "comment", "type", "details"]));
    expect(logs).toEqual([
      {
        logId: 55,
        pageTitle: "Test",
        timestamp: "2026-03-01T00:00:00Z",
        comment: "vandalism",
        action: "protect",
        level: "semi",
        expiry: null,
        reasonCategory: "vandalism",
      },
    ]);
  });
});

describe("retryAfterMs", () => {
  const now = Date.parse("2026-01-01T00:00:00Z");

  it("reads delta-seconds", () => {
    expect(retryAfterMs("21", now)).toBe(21_000);
  });

  it("reads an HTTP-date", () => {
    expect(retryAfterMs("Thu, 01 Jan 2026 00:00:30 GMT", now)).toBe(30_000);
  });

  it("treats a date in the past as no wait", () => {
    expect(retryAfterMs("Wed, 31 Dec 2025 23:59:00 GMT", now)).toBe(0);
  });

  it("caps a long wait", () => {
    expect(retryAfterMs("3600", now)).toBe(60_000);
  });

  it("returns undefined for a missing or unreadable header", () => {
    expect(retryAfterMs(null, now)).toBeUndefined();
    expect(retryAfterMs("soon", now)).toBeUndefined();
  });
});

describe("longitudinal history ingestion", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const sampleMetadata: RevisionMetadata[] = [
    {
      revId: 1,
      parentId: 0,
      pageId: 10,
      pageTitle: "Sample",
      timestamp: "2024-01-05T00:00:00Z",
      user: "Alice",
      comment: "initial",
      size: 1000,
      minor: false,
      sha1: "aaa",
    },
    {
      revId: 2,
      parentId: 1,
      pageId: 10,
      pageTitle: "Sample",
      timestamp: "2024-01-10T00:00:00Z",
      user: "Bob",
      comment: "major expansion",
      size: 4500,
      minor: false,
      sha1: "bbb",
    },
    {
      revId: 3,
      parentId: 2,
      pageId: 10,
      pageTitle: "Sample",
      timestamp: "2024-01-11T00:00:00Z",
      user: "Alice",
      comment: "Undid revision 2 by Bob",
      size: 1000,
      minor: false,
      sha1: "aaa",
    },
    {
      revId: 4,
      parentId: 3,
      pageId: 10,
      pageTitle: "Sample",
      timestamp: "2024-02-05T00:00:00Z",
      user: "Charlie",
      comment: "added sources",
      size: 2600,
      minor: false,
      sha1: "ccc",
    },
  ];

  it("computeFullHistoryTelemetry detects summary reverts, SHA-1 identity reverts, and pseudonymous revert pairs", () => {
    const telemetry = computeFullHistoryTelemetry(sampleMetadata);
    expect(telemetry.totalRevisions).toBe(4);
    expect(telemetry.distinctActors).toBe(3);
    expect(telemetry.summaryReverts).toBe(1);
    expect(telemetry.sha1IdentityReverts).toBe(1);
    expect(telemetry.topRevertPairs).toEqual([["Actor_1 ↺ Actor_2", 1]]);
    expect(telemetry.monthlyVelocity).toHaveLength(2);
    expect(telemetry.monthlyVelocity[0].month).toBe("2024-01");
    expect(telemetry.monthlyVelocity[0].revisions).toBe(3);
    expect(telemetry.monthlyVelocity[1].month).toBe("2024-02");
  });

  it("selectLongitudinalRevisions anchors monthly checkpoints and preserves endpoints", () => {
    const selected = selectLongitudinalRevisions(sampleMetadata, 3);
    expect(selected.length).toBeLessThanOrEqual(3);
    expect(selected[0].revId).toBe(1);
    expect(selected[selected.length - 1].revId).toBe(4);
  });

  it("fetchRevisionsByIds deduplicates identical SHA-1 revisions across network batches", async () => {
    const client = new MediaWikiClient({ apiUrl: "https://en.wikipedia.org/w/api.php", minDelayMs: 0 });
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        query: {
          pages: {
            "10": {
              pageid: 10,
              title: "Sample",
              revisions: [
                {
                  revid: 1,
                  parentid: 0,
                  timestamp: "2024-01-05T00:00:00Z",
                  user: "Alice",
                  comment: "initial",
                  size: 1000,
                  slots: { main: { content: "shared wikitext" } },
                },
                {
                  revid: 2,
                  parentid: 1,
                  timestamp: "2024-01-10T00:00:00Z",
                  user: "Bob",
                  comment: "major expansion",
                  size: 4500,
                  slots: { main: { content: "expanded wikitext" } },
                },
              ],
            },
          },
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const metadataByRevId = new Map(sampleMetadata.slice(0, 3).map((m) => [m.revId, m]));
    const revs = await client.fetchRevisionsByIds([1, 2, 3], { metadataByRevId });

    // Revision 3 shares sha1 "aaa" with Revision 1, so revids= only fetches 1|2
    const requestedRevIds = new URL(fetchMock.mock.calls[0][0] as string).searchParams.get("revids");
    expect(requestedRevIds).toBe("1|2");
    expect(revs).toHaveLength(3);
    expect(revs[2].revId).toBe(3);
    expect(revs[2].content).toBe("shared wikitext");
  });
});

describe("MediaWikiClient requests a minute", () => {
  const ok = () => jsonResponse(revisionsPage([1]));
  // Wikimedia's clients share one budget for the whole file, so these start long after any slot an
  // earlier test took, and read times from there.
  const START = Date.parse("2040-01-01T00:00:00Z");

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => ok()),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** Sends `count` requests through `clients` in turn and returns how long after START each went out. */
  async function sentAt(clients: MediaWikiClient[], count: number): Promise<number[]> {
    const sent: number[] = [];
    vi.mocked(fetch).mockImplementation(async () => {
      sent.push(Date.now() - START);
      return ok();
    });
    const all = Promise.all(Array.from({ length: count }, (_, i) => clients[i % clients.length].fetchSections([1], 0)));
    await vi.runAllTimersAsync();
    await all;
    return sent.sort((a, b) => a - b);
  }

  it("holds a client to its own budget when given one", async () => {
    const client = new MediaWikiClient({
      apiUrl: "https://wiki.example/w/api.php",
      minDelayMs: 0,
      requestsPerMinute: 3,
    });
    expect(await sentAt([client], 5)).toEqual([0, 0, 0, 60_000, 60_000]);
  });

  it("sets no budget for a wiki that isn't Wikimedia's", async () => {
    const client = new MediaWikiClient({ apiUrl: "https://wiki.example/w/api.php", minDelayMs: 0 });
    expect(await sentAt([client], 400)).toEqual(Array(400).fill(0));
  });

  it("counts every Wikimedia wiki's client against one budget of 180 a minute", async () => {
    const clients = ["en.wikipedia.org", "de.wikipedia.org", "www.wikidata.org"].map(
      (host) => new MediaWikiClient({ apiUrl: `https://${host}/w/api.php`, minDelayMs: 0 }),
    );
    const sent = await sentAt(clients, WIKIMEDIA_REQUESTS_PER_MINUTE + 30);
    expect(sent.filter((t) => t < 60_000)).toHaveLength(WIKIMEDIA_REQUESTS_PER_MINUTE);
    expect(sent.filter((t) => t >= 60_000)).toHaveLength(30);
  });

  it("lets a Wikimedia client opt out with an infinite budget", async () => {
    const client = new MediaWikiClient({ minDelayMs: 0, requestsPerMinute: Number.POSITIVE_INFINITY });
    expect(await sentAt([client], 400)).toEqual(Array(400).fill(0));
  });
});

describe("isWikimediaUrl", () => {
  it("names Wikimedia's wikis and nobody else's", () => {
    for (const url of [
      "https://en.wikipedia.org/w/api.php",
      "https://www.wikidata.org/w/api.php",
      "https://commons.wikimedia.org/w/api.php",
      "https://wikimedia.org/api/rest_v1/",
    ]) {
      expect(isWikimediaUrl(url)).toBe(true);
    }
    for (const url of [
      "https://starwars.fandom.com/api.php",
      "https://wiki.example.org/w/api.php",
      "https://notwikipedia.org/w/api.php",
      "https://wikipedia.org.example.com/w/api.php",
      "not a url",
    ]) {
      expect(isWikimediaUrl(url)).toBe(false);
    }
  });
});

describe("the default User-Agent", () => {
  afterEach(() => {
    setDefaultUserAgent(undefined);
    vi.unstubAllGlobals();
  });

  async function sentUserAgent(client: MediaWikiClient): Promise<string> {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(revisionsPage([1])));
    vi.stubGlobal("fetch", fetchMock);
    await client.fetchSections([1], 0);
    return fetchMock.mock.calls[0][1].headers["User-Agent"];
  }
  const api = { apiUrl: "https://wiki.example/w/api.php", minDelayMs: 0 };

  it("is Refract's own until one is set, and again once it is cleared", async () => {
    expect(await sentUserAgent(new MediaWikiClient(api))).toBe(DEFAULT_USER_AGENT);
    setDefaultUserAgent("MyTool/1.0 (https://example.org; me@example.org) Refract/9.9.9");
    expect(defaultUserAgent()).toBe("MyTool/1.0 (https://example.org; me@example.org) Refract/9.9.9");
    expect(await sentUserAgent(new MediaWikiClient(api))).toBe(
      "MyTool/1.0 (https://example.org; me@example.org) Refract/9.9.9",
    );
    setDefaultUserAgent(undefined);
    expect(await sentUserAgent(new MediaWikiClient(api))).toBe(DEFAULT_USER_AGENT);
  });

  it("gives way to a client's own", async () => {
    setDefaultUserAgent("Default/1.0 (ops@example.org)");
    expect(await sentUserAgent(new MediaWikiClient({ ...api, userAgent: "Mine/2.0 (me@example.org)" }))).toBe(
      "Mine/2.0 (me@example.org)",
    );
  });
});

describe("MediaWikiClient requests in flight", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** A wiki that answers each request after 5 ms and records how many were open at once. */
  function slowWiki() {
    const state = { open: 0, most: 0, requests: 0 };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        state.open++;
        state.requests++;
        state.most = Math.max(state.most, state.open);
        await new Promise((resolve) => setTimeout(resolve, 5));
        state.open--;
        return jsonResponse(revisionsPage([1]));
      }),
    );
    return state;
  }
  const unlimitedRate = { minDelayMs: 0, requestsPerMinute: Number.POSITIVE_INFINITY };

  it("keeps every Wikimedia client in the process to 3 at once", async () => {
    const wiki = slowWiki();
    const clients = ["en.wikipedia.org", "de.wikipedia.org", "www.wikidata.org"].map(
      (host) => new MediaWikiClient({ apiUrl: `https://${host}/w/api.php`, ...unlimitedRate }),
    );
    // Three pages at once, each asking for 8 batches in parallel: 24 requests wanted together.
    await Promise.all(
      clients.flatMap((client) => Array.from({ length: 8 }, (_, i) => client.fetchSections([i + 1], 0))),
    );
    expect(wiki.requests).toBe(24);
    expect(wiki.most).toBe(WIKIMEDIA_MAX_CONCURRENT);
  });

  it("sets no such limit for another wiki, and lets a client set its own", async () => {
    const wiki = slowWiki();
    const elsewhere = new MediaWikiClient({ apiUrl: "https://wiki.example/w/api.php", ...unlimitedRate });
    await Promise.all(Array.from({ length: 10 }, (_, i) => elsewhere.fetchSections([i + 1], 0)));
    expect(wiki.most).toBe(10);

    const own = slowWiki();
    const capped = new MediaWikiClient({
      apiUrl: "https://wiki.example/w/api.php",
      maxConcurrent: 2,
      ...unlimitedRate,
    });
    await Promise.all(Array.from({ length: 10 }, (_, i) => capped.fetchSections([i + 1], 0)));
    expect(own.most).toBe(2);
  });

  it("gives back a response whose body can still be read after its turn ends", async () => {
    slowWiki();
    const client = new MediaWikiClient({ ...unlimitedRate });
    expect(await client.fetchSections([1], 0)).toEqual(new Map([[1, "r1"]]));
  });
});

describe("trace context", () => {
  it("sends the active run trace ID on wiki requests and clears it", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(revisionsPage([1])));
    vi.stubGlobal("fetch", fetchMock);
    setRunTraceId("0123456789abcdef0123456789abcdef");
    const client = new MediaWikiClient({ apiUrl: "https://example.test/w/api.php", minDelayMs: 0 });
    await client.fetchRevisions("Test");
    expect(fetchMock.mock.calls[0][1].headers["X-Refract-Trace-Id"]).toBe("0123456789abcdef0123456789abcdef");
    setRunTraceId(null);
  });
});
