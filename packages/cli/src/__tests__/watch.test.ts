import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FAKE_API,
  type FakeHistoryRevision,
  fakeMediaWikiStats,
  installFakeMediaWiki,
} from "../../../../tests/support/fake-mediawiki.js";
import { runWatch } from "../commands/watch.js";

describe("runWatch polling", () => {
  let restore = () => {};
  let stop = () => {};
  afterEach(() => {
    stop();
    restore();
    vi.restoreAllMocks();
  });

  const withText = () =>
    fakeMediaWikiStats.requests.filter((url) => (url.searchParams.get("rvprop") ?? "").includes("content")).length;

  it("asks for a revision's text only once the page has a new revision", async () => {
    const history: FakeHistoryRevision[] = [
      { revid: 1000, timestamp: "2024-01-01T00:00:00Z", content: "== Overview ==\nEarth is a planet.\n" },
      { revid: 1001, timestamp: "2024-01-02T00:00:00Z", content: "== Overview ==\nEarth is the third planet.\n" },
    ];
    restore = installFakeMediaWiki({ history });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const printed = () => log.mock.calls.map((call) => call.join(" ")).join("\n");
    // The watch ends on a signal; its handler is taken here and called when the test is done.
    vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    vi.spyOn(process, "on").mockImplementation(((_event: string, handler: () => void) => {
      stop = handler;
      return process;
    }) as never);

    await runWatch("Earth", undefined, FAKE_API, 5);
    expect(printed()).toContain("latest revision: 1001");
    expect(withText()).toBe(0);

    // Several polls of a page nobody edited: one revision's metadata each, no text.
    await vi.waitFor(() => expect(fakeMediaWikiStats.requests.length).toBeGreaterThanOrEqual(4), { timeout: 5000 });
    expect(withText()).toBe(0);
    expect(fakeMediaWikiStats.requests.every((url) => url.searchParams.get("rvlimit") === "1")).toBe(true);

    history.push({
      revid: 1002,
      timestamp: "2024-01-03T00:00:00Z",
      comment: "add a source",
      content: "== Overview ==\nEarth is the third planet.<ref>{{cite book |title=Planets}}</ref>\n",
    });
    await vi.waitFor(() => expect(printed()).toContain("NEW REVISION 1002"), { timeout: 5000 });
    expect(printed()).toContain("citation_added");
    expect(withText()).toBe(1);

    // Quiet again: back to metadata alone.
    const seen = fakeMediaWikiStats.requests.length;
    await vi.waitFor(() => expect(fakeMediaWikiStats.requests.length).toBeGreaterThanOrEqual(seen + 2), {
      timeout: 5000,
    });
    expect(withText()).toBe(1);
  });
});
