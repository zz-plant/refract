import type { SourceAttribution } from "@refract-org/evidence-graph";

const CC_BY_SA_4 = { license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/" };

/**
 * The Wikimedia projects whose pages' text is offered under CC BY-SA 4.0 throughout. Projects that
 * offer some pages under other terms (Wikidata's and Commons' data, MediaWiki.org's help pages,
 * Wikinews, Wikisource's texts) are left out, so their license reads as not known rather than wrong.
 */
const CC_BY_SA_PROJECTS: ReadonlyArray<readonly [domain: string, name: string]> = [
  ["wikipedia.org", "Wikipedia"],
  ["wiktionary.org", "Wiktionary"],
  ["wikibooks.org", "Wikibooks"],
  ["wikiquote.org", "Wikiquote"],
  ["wikiversity.org", "Wikiversity"],
  ["wikivoyage.org", "Wikivoyage"],
];

function parseUrl(text: string): URL | undefined {
  try {
    return new URL(text);
  } catch {
    return undefined;
  }
}

function projectOf(host: string): string | undefined {
  return CC_BY_SA_PROJECTS.find(([domain]) => host === domain || host.endsWith(`.${domain}`))?.[1];
}

/** `index.php` beside the wiki's `api.php`, with these parameters and nothing else the API URL carried. */
function indexUrl(api: URL, params: Record<string, string>): string {
  const url = new URL(api.origin);
  url.pathname = api.pathname.replace(/[^/]*$/, "index.php");
  url.search = new URLSearchParams(params).toString();
  return url.href;
}

/**
 * The credit a page's text needs when it is reused: the page's title, links to it and to the history
 * that lists its contributors, and its license. The license is stated only for the Wikimedia projects
 * that offer all their text under one; for any other wiki the notice says to check the wiki's terms.
 *
 * `apiUrl` is the wiki's `api.php`. Pass null when the text did not come with its wiki, as from an
 * XML dump read without one: the credit then has the title alone.
 */
export function sourceAttribution(
  pageTitle: string,
  apiUrl: string | null = "https://en.wikipedia.org/w/api.php",
): SourceAttribution {
  const api = apiUrl === null ? undefined : parseUrl(apiUrl);
  if (!api) {
    return {
      pageTitle,
      notice: `Excerpts from the page "${pageTitle}" and its revisions. Its wiki and license are not known to Refract; check them before reuse.`,
    };
  }
  const links = {
    url: indexUrl(api, { title: pageTitle }),
    historyUrl: indexUrl(api, { title: pageTitle, action: "history" }),
  };
  const project = projectOf(api.hostname.toLowerCase());
  if (!project) {
    return {
      pageTitle,
      ...links,
      notice: `Excerpts from the page "${pageTitle}" on ${api.host} and its revisions, by its contributors. Its license is not known to Refract; check the wiki's terms before reuse.`,
    };
  }
  return {
    pageTitle,
    ...links,
    ...CC_BY_SA_4,
    notice: `Excerpts from the ${project} page "${pageTitle}" and its revisions, by its contributors (listed in its history), under ${CC_BY_SA_4.license}.`,
  };
}
