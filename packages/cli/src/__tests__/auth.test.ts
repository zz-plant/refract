import { afterEach, describe, expect, it, vi } from "vitest";
import { clientCredentialsFromEnv, cliUserAgent, extractAuth, requestsPerMinuteFrom } from "../index.js";
import { REFRACT_VERSION } from "../version.js";

describe("extractAuth", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("does not pick up generically named client credentials from the environment", () => {
    // Set for some other tool on a CI runner. These used to be read as Refract's
    // and sent as headers to whatever wiki was queried, Wikipedia by default.
    vi.stubEnv("OAUTH_CLIENT_ID", "someone-elses-id");
    vi.stubEnv("OAUTH_CLIENT_SECRET", "someone-elses-secret");

    expect(extractAuth({})).toBeUndefined();
  });

  it("reads client credentials from the REFRACT_-prefixed variables", () => {
    vi.stubEnv("REFRACT_OAUTH_CLIENT_ID", "id");
    vi.stubEnv("REFRACT_OAUTH_CLIENT_SECRET", "secret");

    expect(extractAuth({})).toMatchObject({ oauthClientId: "id", oauthClientSecret: "secret" });
  });

  it("passes explicit flags through", () => {
    expect(extractAuth({ apiKey: "token" })).toMatchObject({ apiKey: "token" });
  });
});

describe("cliUserAgent", () => {
  it("puts whoever runs the CLI first and Refract after, as Wikimedia's User-Agent policy asks", () => {
    expect(cliUserAgent("  MyTool/1.0 (https://example.org/mytool; me@example.org) ")).toBe(
      `MyTool/1.0 (https://example.org/mytool; me@example.org) Refract/${REFRACT_VERSION}`,
    );
  });

  it("sends Refract's own name and contact, at this version, when nobody is named", () => {
    for (const none of [undefined, "", "   "]) {
      expect(cliUserAgent(none)).toBe(
        `Refract/${REFRACT_VERSION} (https://github.com/refract-org/refract; refract@nextconsensus.com)`,
      );
    }
  });

  it("refuses text a header can't carry", () => {
    expect(() => cliUserAgent("MyTool/1.0\r\nX-Injected: 1")).toThrow(/printable ASCII/);
    expect(() => cliUserAgent("Tøol/1.0")).toThrow(/printable ASCII/);
  });
});

describe("clientCredentialsFromEnv", () => {
  it("reads the consumer from the REFRACT_WIKI_ variables", () => {
    expect(clientCredentialsFromEnv({ REFRACT_WIKI_CLIENT_ID: " id ", REFRACT_WIKI_CLIENT_SECRET: "secret" })).toEqual({
      clientId: "id",
      clientSecret: "secret",
    });
    expect(
      clientCredentialsFromEnv({
        REFRACT_WIKI_CLIENT_ID: "id",
        REFRACT_WIKI_CLIENT_SECRET: "secret",
        REFRACT_WIKI_TOKEN_URL: "https://wiki.example/w/rest.php/oauth2/access_token",
      }),
    ).toMatchObject({ tokenUrl: "https://wiki.example/w/rest.php/oauth2/access_token" });
  });

  it("is nothing when neither is set, and ignores the gateway-header variables", () => {
    expect(clientCredentialsFromEnv({})).toBeUndefined();
    expect(
      clientCredentialsFromEnv({
        REFRACT_OAUTH_CLIENT_ID: "gateway-id",
        REFRACT_OAUTH_CLIENT_SECRET: "gateway-secret",
      }),
    ).toBeUndefined();
  });

  it("refuses half a consumer instead of running signed out", () => {
    expect(() => clientCredentialsFromEnv({ REFRACT_WIKI_CLIENT_ID: "id" })).toThrow(/both/);
    expect(() => clientCredentialsFromEnv({ REFRACT_WIKI_CLIENT_SECRET: "secret" })).toThrow(/both/);
  });
});

describe("requestsPerMinuteFrom", () => {
  it("reads a number of 1 or more, and nothing from nothing", () => {
    expect(requestsPerMinuteFrom("2000")).toBe(2000);
    expect(requestsPerMinuteFrom(undefined)).toBeUndefined();
    expect(requestsPerMinuteFrom("  ")).toBeUndefined();
  });

  it("refuses what is not a rate", () => {
    for (const bad of ["0", "-5", "fast", "Infinity"]) expect(() => requestsPerMinuteFrom(bad)).toThrow(/1 or more/);
  });
});
