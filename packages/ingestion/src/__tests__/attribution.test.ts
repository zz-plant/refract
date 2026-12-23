import { describe, expect, it } from "vitest";
import { sourceAttribution } from "../attribution.js";

describe("sourceAttribution", () => {
  it("links the page and its history and states the license on a Wikipedia edition", () => {
    expect(sourceAttribution("Solar System/Notes & more", "https://de.wikipedia.org/w/api.php")).toEqual({
      pageTitle: "Solar System/Notes & more",
      url: "https://de.wikipedia.org/w/index.php?title=Solar+System%2FNotes+%26+more",
      historyUrl: "https://de.wikipedia.org/w/index.php?title=Solar+System%2FNotes+%26+more&action=history",
      license: "CC BY-SA 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
      notice: expect.stringContaining('the Wikipedia page "Solar System/Notes & more"'),
    });
  });

  it("is about English Wikipedia by default, as the client is", () => {
    expect(sourceAttribution("Earth").url).toBe("https://en.wikipedia.org/w/index.php?title=Earth");
  });

  it.each([
    "https://bitcoin.fandom.com/api.php",
    "https://wiki.example/w/api.php",
    // Offer some of their pages under other terms.
    "https://www.wikidata.org/w/api.php",
    "https://commons.wikimedia.org/w/api.php",
    "https://www.mediawiki.org/w/api.php",
    "https://en.wikisource.org/w/api.php",
    // Not Wikipedia, whatever its name ends with.
    "https://notwikipedia.org/w/api.php",
  ])("does not state a license for %s", (api) => {
    const credit = sourceAttribution("Page", api);
    expect(credit.url).toBe(new URL("index.php?title=Page", api).href);
    expect(credit.license).toBeUndefined();
    expect(credit.licenseUrl).toBeUndefined();
    expect(credit.notice).toContain("not known to Refract");
  });

  it("carries nothing else the API address held into the links", () => {
    const credit = sourceAttribution("Page", "https://user:secret@wiki.example/w/api.php?token=abc#x");
    expect(credit.url).toBe("https://wiki.example/w/index.php?title=Page");
    expect(JSON.stringify(credit)).not.toMatch(/secret|abc/);
  });

  it("gives the title alone when the wiki is not known", () => {
    expect(sourceAttribution("Page", null)).toEqual({
      pageTitle: "Page",
      notice: expect.stringContaining("not known to Refract"),
    });
  });
});
