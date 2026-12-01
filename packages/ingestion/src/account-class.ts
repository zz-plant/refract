/**
 * The kind of account behind an edit, and how old it was, without who it is.
 *
 * A revision says whether it was a logged-out edit (`anon`) or a temporary
 * account's (`temp`). Whether a named account is in the bot group, and when
 * it was registered, come from one `list=users` request per 50 accounts with
 * `usprop=registration|groups`. Nothing else about an account is read: not
 * its edit count, not its contributions, nothing about its activity on any
 * other page. Only the class and a coarse age reach a revision, never the
 * registration date, and the account's name is never carried with them.
 */
import type { AccountAge, ActorClass } from "@refract-org/evidence-graph";

/** The most names `list=users` takes in one request without bot rights. */
export const USERS_PER_REQUEST = 50;

const DAY_MS = 86_400_000;

/** Whether a revision's user is an IP address: dotted IPv4, or IPv6, which a username cannot be, since it cannot contain ":". */
export function isIpAddress(name: string): boolean {
  const v4 = name.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) return v4.slice(1).every((octet) => Number(octet) <= 255);
  return /^[0-9A-Fa-f:.]+$/.test(name) && name.includes(":");
}

/**
 * An account's age when it made an edit: under a day, a week or 30 days, or
 * older. Undefined when either time is unreadable, or the account's recorded
 * registration falls after the edit, as it can for accounts older than
 * registration logging (2005) or imported from elsewhere.
 */
export function accountAgeAt(registration: string, editTimestamp: string): AccountAge | undefined {
  const age = Date.parse(editTimestamp) - Date.parse(registration);
  if (!Number.isFinite(age) || age < 0) return undefined;
  if (age < DAY_MS) return "under_a_day";
  if (age < 7 * DAY_MS) return "under_a_week";
  if (age < 30 * DAY_MS) return "under_a_month";
  return "older";
}

/** One entry of a `list=users` response with `usprop=registration|groups`. */
export interface ListedUser {
  name: string;
  userid?: number;
  registration?: string | null;
  groups?: string[];
  missing?: boolean;
  invalid?: boolean;
}

/** What `list=users` says about an account: its class and registration, or nothing for a missing or unreadable one. */
export function classifyListedUser(user: ListedUser): { actorClass: ActorClass; registration?: string } | undefined {
  if (user.invalid) return isIpAddress(user.name) ? { actorClass: "ip" } : undefined;
  if (user.missing) return undefined;
  const groups = user.groups ?? [];
  // A temporary account is in the "temp" group, not "user".
  const actorClass: ActorClass = groups.includes("temp") ? "temporary" : groups.includes("bot") ? "bot" : "registered";
  return user.registration ? { actorClass, registration: user.registration } : { actorClass };
}
