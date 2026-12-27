import { defaultUserAgent, isWikimediaUrl } from "./wikimedia.js";

/** Where Wikimedia's wikis issue OAuth 2 access tokens: one endpoint, on Meta-Wiki, for all of them. */
export const WIKIMEDIA_TOKEN_URL = "https://meta.wikimedia.org/w/rest.php/oauth2/access_token";

/** An OAuth 2 consumer registered for the client-credentials flow, and where it gets its tokens. */
export interface ClientCredentials {
  clientId: string;
  clientSecret: string;
  /**
   * The wiki's `rest.php/oauth2/access_token`. Unset, Wikimedia's wikis use WIKIMEDIA_TOKEN_URL and
   * any other wiki uses the `rest.php` beside its `api.php`.
   */
  tokenUrl?: string;
}

/** Renew this long before a token expires, so one in flight is not refused. */
const RENEW_BEFORE_MS = 60_000;
/** The lifetime assumed when a token response names none. Wikimedia's last four hours. */
const DEFAULT_LIFETIME_S = 3600;

/**
 * The token endpoint for a wiki's API URL: `tokenUrl` when given, Wikimedia's for its wikis, and
 * otherwise the `rest.php` in the same directory as `api.php`. Undefined when none can be worked out.
 */
export function tokenUrlFor(apiUrl: string, tokenUrl?: string): string | undefined {
  if (tokenUrl) return tokenUrl;
  if (isWikimediaUrl(apiUrl)) return WIKIMEDIA_TOKEN_URL;
  return /\/api\.php$/.test(apiUrl) ? apiUrl.replace(/api\.php$/, "rest.php/oauth2/access_token") : undefined;
}

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return undefined;
  }
}

/**
 * Whether a token from `tokenUrl` belongs on requests to `apiUrl`: both on Wikimedia's wikis, which
 * share accounts, or both on one host. A token is a credential, so it is never sent to a wiki other
 * than the one that issued it.
 */
export function tokenBelongsOn(apiUrl: string, tokenUrl: string): boolean {
  if (isWikimediaUrl(tokenUrl)) return isWikimediaUrl(apiUrl);
  const host = hostOf(tokenUrl);
  return host !== undefined && host === hostOf(apiUrl);
}

/**
 * OAuth 2's client-credentials grant: trades a consumer's ID and secret for a short-lived access
 * token, keeps it until shortly before it expires, and asks again then. Wikimedia counts requests
 * carrying such a token as the consumer's account, which an owner-only token alone does not get.
 */
export class ClientCredentialsGrant {
  private token?: { value: string; expiresAt: number };
  private pending?: Promise<string>;

  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    readonly tokenUrl: string,
  ) {}

  /** A token good for at least the next minute. Concurrent callers share one request. */
  async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.expiresAt - RENEW_BEFORE_MS) return this.token.value;
    this.pending ??= this.request().finally(() => {
      this.pending = undefined;
    });
    return this.pending;
  }

  /** Forgets `token` if it is the one held, so the next call asks for a new one. For a wiki that refused it. */
  invalidate(token: string): void {
    if (this.token?.value === token) this.token = undefined;
  }

  private async request(): Promise<string> {
    let response: Response;
    try {
      // codeql[js/request-forgery] operator-chosen token URL
      response = await fetch(this.tokenUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
          "User-Agent": defaultUserAgent(),
        },
        body: new URLSearchParams({
          grant_type: "client_credentials",
          client_id: this.clientId,
          client_secret: this.clientSecret,
        }).toString(),
        signal: AbortSignal.timeout(30000),
      });
    } catch (err) {
      throw new Error(`OAuth token request to ${this.tokenUrl} failed: ${err instanceof Error ? err.message : err}`);
    }

    const body = (await response.json().catch(() => undefined)) as
      | { access_token?: unknown; expires_in?: unknown; error?: unknown; error_description?: unknown }
      | undefined;
    if (!response.ok) {
      const why = [body?.error, body?.error_description].filter((part) => typeof part === "string").join(": ");
      throw new Error(
        `OAuth token request to ${this.tokenUrl} was refused (${response.status}${why ? `, ${why}` : ""}). Check the client ID and secret, and that the consumer is registered for the client-credentials flow.`,
      );
    }
    if (typeof body?.access_token !== "string" || body.access_token === "") {
      throw new Error(`OAuth token response from ${this.tokenUrl} carried no access_token`);
    }
    const lifetime = typeof body.expires_in === "number" && body.expires_in > 0 ? body.expires_in : DEFAULT_LIFETIME_S;
    this.token = { value: body.access_token, expiresAt: Date.now() + lifetime * 1000 };
    return this.token.value;
  }
}

let defaultCredentials: ClientCredentials | undefined;

/**
 * Sets the consumer every MediaWikiClient made afterwards signs in with when its own
 * `auth.clientCredentials` is not given. As with a client's own, they are used only on the wiki
 * that issues their tokens. `undefined` clears them.
 */
export function setDefaultClientCredentials(credentials: ClientCredentials | undefined): void {
  defaultCredentials = credentials;
}

/** The consumer a client signs in with when it is given none. */
export function defaultClientCredentials(): ClientCredentials | undefined {
  return defaultCredentials;
}

const grants = new Map<string, ClientCredentialsGrant>();

/** One grant per consumer and endpoint for the process, so every client of a wiki shares a token. */
export function grantFor(credentials: ClientCredentials, tokenUrl: string): ClientCredentialsGrant {
  const key = JSON.stringify([tokenUrl, credentials.clientId, credentials.clientSecret]);
  let grant = grants.get(key);
  if (!grant) {
    grant = new ClientCredentialsGrant(credentials.clientId, credentials.clientSecret, tokenUrl);
    grants.set(key, grant);
  }
  return grant;
}
