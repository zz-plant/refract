import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ClientCredentialsGrant,
  setDefaultClientCredentials,
  tokenBelongsOn,
  tokenUrlFor,
  WIKIMEDIA_TOKEN_URL,
} from "../client-credentials.js";
import { MediaWikiClient } from "../mediawiki-client.js";
import { setWikimediaRequestsPerMinute, WIKIMEDIA_REQUESTS_PER_MINUTE } from "../wikimedia.js";

const TOKEN_URL = "https://wiki.example/w/rest.php/oauth2/access_token";
const API_URL = "https://wiki.example/w/api.php";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** A wiki and its token endpoint: counts the tokens issued and records what each request carried. */
function fakeWiki(options: { lifetime?: number; refuse?: (authorization: string | undefined) => boolean } = {}) {
  const calls: { url: string; authorization?: string; body?: string }[] = [];
  let issued = 0;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const authorization = (init?.headers as Record<string, string> | undefined)?.Authorization;
    calls.push({ url: String(url), authorization, body: init?.body as string | undefined });
    if (String(url).includes("/oauth2/access_token")) {
      issued++;
      return json({ token_type: "Bearer", expires_in: options.lifetime ?? 14_400, access_token: `token-${issued}` });
    }
    if (options.refuse?.(authorization)) return new Response("unauthorized", { status: 401 });
    return json({ query: { pages: [{ pageid: 7, title: "Test", revisions: [] }] } });
  });
  vi.stubGlobal("fetch", fetchMock);
  return {
    calls,
    tokenRequests: () => calls.filter((c) => c.url.includes("/oauth2/access_token")),
    apiRequests: () => calls.filter((c) => !c.url.includes("/oauth2/access_token")),
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setDefaultClientCredentials(undefined);
  setWikimediaRequestsPerMinute(undefined);
});

describe("ClientCredentialsGrant", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });

  it("posts the consumer's ID and secret as a form, and nothing else", async () => {
    const wiki = fakeWiki();
    const grant = new ClientCredentialsGrant("the-id", "the secret&more", TOKEN_URL);

    expect(await grant.accessToken()).toBe("token-1");

    const [request] = wiki.tokenRequests();
    expect(request.url).toBe(TOKEN_URL);
    expect(Object.fromEntries(new URLSearchParams(request.body))).toEqual({
      grant_type: "client_credentials",
      client_id: "the-id",
      client_secret: "the secret&more",
    });
    expect(request.authorization).toBeUndefined();
  });

  it("keeps a token until a minute before it expires, then asks again", async () => {
    const wiki = fakeWiki({ lifetime: 600 });
    const grant = new ClientCredentialsGrant("id", "secret", TOKEN_URL);

    expect(await grant.accessToken()).toBe("token-1");
    vi.setSystemTime(539_000);
    expect(await grant.accessToken()).toBe("token-1");
    vi.setSystemTime(540_000);
    expect(await grant.accessToken()).toBe("token-2");
    expect(wiki.tokenRequests()).toHaveLength(2);
  });

  it("sends one request for callers that ask at once", async () => {
    const wiki = fakeWiki();
    const grant = new ClientCredentialsGrant("id", "secret", TOKEN_URL);

    expect(await Promise.all([grant.accessToken(), grant.accessToken(), grant.accessToken()])).toEqual([
      "token-1",
      "token-1",
      "token-1",
    ]);
    expect(wiki.tokenRequests()).toHaveLength(1);
  });

  it("says why a refusal happened, without the secret", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ error: "invalid_client", error_description: "Client authentication failed" }, 401)),
    );
    const grant = new ClientCredentialsGrant("id", "hunter2-secret", TOKEN_URL);

    const failure = await grant.accessToken().catch((err: Error) => err.message);
    expect(failure).toContain("401, invalid_client: Client authentication failed");
    expect(failure).not.toContain("hunter2-secret");
  });

  it("refuses a response with no token, and asks again next time", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ token_type: "Bearer" }))
      .mockResolvedValueOnce(json({ access_token: "token-ok", expires_in: 60 }));
    vi.stubGlobal("fetch", fetchMock);
    const grant = new ClientCredentialsGrant("id", "secret", TOKEN_URL);

    await expect(grant.accessToken()).rejects.toThrow(/no access_token/);
    expect(await grant.accessToken()).toBe("token-ok");
  });
});

describe("tokenUrlFor and tokenBelongsOn", () => {
  it("uses Meta-Wiki for Wikimedia's wikis, the wiki's own rest.php elsewhere, and a given URL first", () => {
    expect(tokenUrlFor("https://de.wikipedia.org/w/api.php")).toBe(WIKIMEDIA_TOKEN_URL);
    expect(tokenUrlFor("https://wiki.example/w/api.php")).toBe(TOKEN_URL);
    expect(tokenUrlFor("https://wiki.example/w/api.php", "https://sso.example/token")).toBe(
      "https://sso.example/token",
    );
    expect(tokenUrlFor("https://wiki.example/custom-endpoint")).toBeUndefined();
  });

  it("keeps a token on the wiki that issued it", () => {
    expect(tokenBelongsOn("https://en.wikipedia.org/w/api.php", WIKIMEDIA_TOKEN_URL)).toBe(true);
    expect(tokenBelongsOn("https://www.wikidata.org/w/api.php", WIKIMEDIA_TOKEN_URL)).toBe(true);
    expect(tokenBelongsOn("https://starwars.fandom.com/api.php", WIKIMEDIA_TOKEN_URL)).toBe(false);
    expect(tokenBelongsOn(API_URL, TOKEN_URL)).toBe(true);
    expect(tokenBelongsOn("https://other.example/w/api.php", TOKEN_URL)).toBe(false);
    expect(tokenBelongsOn("https://en.wikipedia.org/w/api.php", TOKEN_URL)).toBe(false);
  });
});

describe("MediaWikiClient with client credentials", () => {
  // Each test uses its own consumer: a consumer's token is shared across clients for the process.
  const consumer = (name: string) => ({ clientId: name, clientSecret: "secret" });

  it("signs its requests with a token it fetched, in place of an API key", async () => {
    const wiki = fakeWiki();
    const client = new MediaWikiClient({
      apiUrl: API_URL,
      minDelayMs: 0,
      auth: { apiKey: "owner-only-token", clientCredentials: consumer("signs") },
    });

    await client.fetchRevisions("Test");
    await client.fetchRevisions("Test");

    expect(wiki.tokenRequests()).toHaveLength(1);
    expect(wiki.apiRequests().map((c) => c.authorization)).toEqual(["Bearer token-1", "Bearer token-1"]);
  });

  it("asks Meta-Wiki for the token on any Wikimedia wiki", async () => {
    const wiki = fakeWiki();
    const client = new MediaWikiClient({
      apiUrl: "https://de.wikipedia.org/w/api.php",
      minDelayMs: 0,
      requestsPerMinute: Number.POSITIVE_INFINITY,
      auth: { clientCredentials: consumer("wikimedia") },
    });

    await client.fetchRevisions("Test");

    expect(wiki.tokenRequests().map((c) => c.url)).toEqual([WIKIMEDIA_TOKEN_URL]);
    expect(wiki.apiRequests()[0].authorization).toBe("Bearer token-1");
  });

  it("sends neither the secret nor a token to a wiki that did not issue it", async () => {
    const wiki = fakeWiki();
    const client = new MediaWikiClient({
      apiUrl: "https://other.example/w/api.php",
      minDelayMs: 0,
      auth: { clientCredentials: { ...consumer("elsewhere"), tokenUrl: TOKEN_URL } },
    });

    await client.fetchRevisions("Test");

    expect(wiki.tokenRequests()).toEqual([]);
    expect(wiki.apiRequests().map((c) => c.authorization)).toEqual([undefined]);
  });

  it("fetches a new token once when the wiki refuses the one it has", async () => {
    const wiki = fakeWiki({ refuse: (authorization) => authorization === "Bearer token-1" });
    const client = new MediaWikiClient({
      apiUrl: API_URL,
      minDelayMs: 0,
      auth: { clientCredentials: consumer("renews") },
    });

    await client.fetchRevisions("Test");

    expect(wiki.tokenRequests()).toHaveLength(2);
    expect(wiki.apiRequests().map((c) => c.authorization)).toEqual(["Bearer token-1", "Bearer token-2"]);
  });

  it("gives up when the wiki refuses the new token too", async () => {
    const wiki = fakeWiki({ refuse: () => true });
    const client = new MediaWikiClient({
      apiUrl: API_URL,
      minDelayMs: 0,
      auth: { clientCredentials: consumer("refused") },
    });

    await expect(client.fetchRevisions("Test")).rejects.toThrow(/401/);
    expect(wiki.tokenRequests()).toHaveLength(2);
    expect(wiki.apiRequests()).toHaveLength(2);
  });

  it("uses the default consumer when a client is given none, on the issuing wiki only", async () => {
    const wiki = fakeWiki();
    setDefaultClientCredentials({ ...consumer("default"), tokenUrl: TOKEN_URL });

    await new MediaWikiClient({ apiUrl: API_URL, minDelayMs: 0 }).fetchRevisions("Test");
    await new MediaWikiClient({ apiUrl: "https://other.example/w/api.php", minDelayMs: 0 }).fetchRevisions("Test");

    expect(wiki.apiRequests().map((c) => c.authorization)).toEqual(["Bearer token-1", undefined]);
  });
});

describe("setWikimediaRequestsPerMinute", () => {
  // Starts long after any slot an earlier test took from the budget Wikimedia's clients share.
  const START = Date.parse("2041-01-01T00:00:00Z");

  async function sentInFirstMinute(count: number): Promise<number> {
    const sent: number[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        sent.push(Date.now() - START);
        return json({ query: { pages: [] } });
      }),
    );
    const client = new MediaWikiClient({ minDelayMs: 0 });
    const all = Promise.all(Array.from({ length: count }, () => client.fetchSections([1], 0)));
    await vi.runAllTimersAsync();
    await all;
    return sent.filter((t) => t < 60_000).length;
  }

  it("raises the allowance Wikimedia's clients share, and restores it", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
    setWikimediaRequestsPerMinute(400);
    expect(await sentInFirstMinute(450)).toBe(400);

    vi.setSystemTime(START + 10 * 60_000);
    setWikimediaRequestsPerMinute(undefined);
    const sent: number[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        sent.push(Date.now());
        return json({ query: { pages: [] } });
      }),
    );
    const client = new MediaWikiClient({ minDelayMs: 0 });
    const all = Promise.all(Array.from({ length: 200 }, () => client.fetchSections([1], 0)));
    await vi.runAllTimersAsync();
    await all;
    expect(sent.filter((t) => t < START + 11 * 60_000)).toHaveLength(WIKIMEDIA_REQUESTS_PER_MINUTE);
  });
});
