/** The settings every command shares, read from the program's flags and the environment. */
import { type ClientCredentials, DEFAULT_USER_AGENT } from "@refract-org/ingestion";
import { REFRACT_VERSION } from "../version.js";

export const DOCS_URL = "https://zz-plant.github.io/refract/";

/**
 * The User-Agent the CLI sends. Wikimedia's User-Agent policy asks for whoever runs a client to
 * name it and give a contact, then the library: `--user-agent` or REFRACT_USER_AGENT gives the
 * first part, and Refract and its version follow. Without one, Refract's own name and contact.
 */
export function cliUserAgent(operator: string | undefined): string {
  const named = operator?.trim();
  if (!named) return DEFAULT_USER_AGENT.replace(/^Refract\/\S+/, `Refract/${REFRACT_VERSION}`);
  if (/[^\x20-\x7e]/.test(named)) {
    throw new Error(
      "The user agent takes printable ASCII only, such as: MyTool/1.0 (https://example.org/mytool; me@example.org)",
    );
  }
  return `${named} Refract/${REFRACT_VERSION}`;
}

/**
 * The OAuth 2 consumer to sign in with, from REFRACT_WIKI_CLIENT_ID and REFRACT_WIKI_CLIENT_SECRET,
 * with REFRACT_WIKI_TOKEN_URL for a wiki that is not Wikimedia's. Read from the environment only: a
 * flag would put the secret in the process listing. Undefined unless both the ID and the secret are set.
 */
export function clientCredentialsFromEnv(env: NodeJS.ProcessEnv = process.env): ClientCredentials | undefined {
  const clientId = env.REFRACT_WIKI_CLIENT_ID?.trim();
  const clientSecret = env.REFRACT_WIKI_CLIENT_SECRET?.trim();
  if (!clientId && !clientSecret) return undefined;
  if (!clientId || !clientSecret) {
    throw new Error("Set both REFRACT_WIKI_CLIENT_ID and REFRACT_WIKI_CLIENT_SECRET, or neither.");
  }
  const tokenUrl = env.REFRACT_WIKI_TOKEN_URL?.trim();
  return { clientId, clientSecret, ...(tokenUrl ? { tokenUrl } : {}) };
}

/** The requests a minute given by --requests-per-minute or REFRACT_REQUESTS_PER_MINUTE, if any. */
export function requestsPerMinuteFrom(given: string | undefined): number | undefined {
  if (given === undefined || given.trim() === "") return undefined;
  const perMinute = Number(given);
  if (!Number.isFinite(perMinute) || perMinute < 1) {
    throw new Error(`Requests per minute takes a number of 1 or more, not "${given}".`);
  }
  return perMinute;
}

/** The maxlag the CLI sends unless told otherwise: the value Wikimedia suggests for unattended tools. */
export const CLI_MAXLAG_SECONDS = 5;

/** The maxlag in seconds from --maxlag or REFRACT_MAXLAG, the CLI's default without one, or undefined for "off". */
export function maxlagFrom(given: string | undefined): number | undefined {
  if (given === undefined || given.trim() === "") return CLI_MAXLAG_SECONDS;
  if (given.trim().toLowerCase() === "off") return undefined;
  const seconds = Number(given);
  if (!Number.isFinite(seconds) || seconds < 1) {
    throw new Error(`--maxlag takes a number of seconds of 1 or more, or off, not "${given}".`);
  }
  return seconds;
}
